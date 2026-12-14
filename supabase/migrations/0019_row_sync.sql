-- Reps: saving change by change, so two devices (phone and watch) can log into
-- the same training at once and nothing is ever lost.
--
-- * Every item and set gets its own id, made on the device (client_id).
-- * A device sends a batch of changes: for each row only the fields it changed
--   ("set"), with the values it had before ("was"). A field whose stored value is
--   still the "was" value simply changes. If the other device changed it in the
--   meantime, the newer change is saved and the other value is kept as an issue,
--   never dropped.
-- * Rows are only removed when a device says so. Their ids are remembered, so a
--   change for them arriving later becomes an issue instead of bringing them back
--   or vanishing. Sets logged on one device for an exercise removed on the other
--   become an issue too.
-- * Each batch has an id; a batch sent again (its answer got lost) is not applied twice.
-- * A batch that cannot be applied at all (an unknown format, ...) is kept whole as
--   an issue, and the call still succeeds so the device can let go of it.
--   The app shows issues under "Watch data issues".
-- * trainings.revision goes up with every batch; the app listens for it (Realtime)
--   and the watch asks for it, to know when to reload the training.
-- * profiles.weight_step: the step for weights on the watch (default 1.25 kg).
--
-- save_training() (0010) stays for now, for phones that have not updated yet;
-- a later migration drops it once the app and the MCP server use sync_training().

begin;

-- ---------------------------------------------------------------------------
-- Row ids, change times, revision
-- ---------------------------------------------------------------------------
alter table public.trainings
  add column changed_at timestamptz,
  add column revision   bigint not null default 0;
grant insert (changed_at) on public.trainings to authenticated;
grant update (changed_at, revision) on public.trainings to authenticated;

alter table public.training_items
  add column client_id  uuid not null default gen_random_uuid(),
  add column changed_at timestamptz;
create unique index training_items_client_id_idx on public.training_items (client_id);

alter table public.sets
  add column client_id  uuid not null default gen_random_uuid(),
  add column changed_at timestamptz;
create unique index sets_client_id_idx on public.sets (client_id);

-- Live updates in the app: only the training row (its revision), so other
-- users' rows and removed rows are never sent anywhere.
alter publication supabase_realtime add table public.trainings;

-- ---------------------------------------------------------------------------
-- Removed rows and applied batches (not reachable through the API)
-- ---------------------------------------------------------------------------
create table private.deleted_rows (
  user_id    uuid not null references auth.users (id) on delete cascade,
  client_id  uuid not null,
  deleted_at timestamptz not null default now(),
  primary key (user_id, client_id)
);
create table private.applied_batches (
  user_id    uuid not null references auth.users (id) on delete cascade,
  batch_id   uuid not null,
  applied_at timestamptz not null default now(),
  primary key (user_id, batch_id)
);
revoke all on private.deleted_rows, private.applied_batches from public, anon, authenticated;

create function private.mark_deleted(ids uuid[])
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.deleted_rows (user_id, client_id)
  select (select auth.uid()), id from unnest(ids) as id
  where (select auth.uid()) is not null and id is not null
  on conflict do nothing;
$$;

create function private.is_deleted(id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.deleted_rows d where d.user_id = (select auth.uid()) and d.client_id = id);
$$;

-- True if the batch was applied before; otherwise remembers it and returns false.
create function private.batch_seen(id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if id is null then return false; end if;
  delete from private.applied_batches where user_id = (select auth.uid()) and applied_at < now() - interval '90 days';
  insert into private.applied_batches (user_id, batch_id) values ((select auth.uid()), id) on conflict do nothing;
  return not found;
end;
$$;
revoke execute on function private.mark_deleted(uuid[]), private.is_deleted(uuid), private.batch_seen(uuid) from public, anon;
grant  execute on function private.mark_deleted(uuid[]), private.is_deleted(uuid), private.batch_seen(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Issues: changes that could not be saved as they were
-- ---------------------------------------------------------------------------
create table public.sync_issues (
  id                 bigint generated always as identity primary key,
  user_id            uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at         timestamptz not null default now(),
  source             text not null check (length(source) <= 40),          -- phone, garmin, ai, ...
  training_client_id uuid,
  started_at         timestamptz,                                          -- the training's start, if known
  reason             text not null check (length(reason) <= 500),          -- shown to the user
  error              text check (length(error) <= 1000),                   -- the database error, for fixing it
  doc                jsonb not null check (pg_column_size(doc) <= 1048576), -- what was not saved
  resolved_at        timestamptz
);
create index sync_issues_user_idx on public.sync_issues (user_id, created_at desc);
alter table public.sync_issues enable row level security;

revoke all on public.sync_issues from anon, authenticated;
grant select on public.sync_issues to authenticated;
grant insert (source, training_client_id, started_at, reason, error, doc) on public.sync_issues to authenticated;
grant update (resolved_at) on public.sync_issues to authenticated;

create policy "sync_issues: read own" on public.sync_issues
  for select to authenticated using (user_id = (select auth.uid()));
create policy "sync_issues: insert own" on public.sync_issues
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "sync_issues: update own" on public.sync_issues
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Weight step on the watch
-- ---------------------------------------------------------------------------
alter table public.profiles add column weight_step numeric(5, 2) not null default 1.25
  check (weight_step > 0 and weight_step <= 20);
grant update (weight_step) on public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- Helpers for sync_training (run as the caller: Row Level Security applies)
-- ---------------------------------------------------------------------------

-- A value as the table stores it, so "60" and 60.00, or two spellings of the same time, compare equal.
create function private.norm(tbl text, field text, val jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  out jsonb;
begin
  execute format('select to_jsonb(x) -> %L from jsonb_populate_record(null::public.%I, $1) x', field, tbl)
    into out using jsonb_build_object(field, val);
  return out;
end;
$$;

create function private.add_issue(ctx jsonb, why text, what jsonb)
returns void
language sql
set search_path = ''
as $$
  insert into public.sync_issues (source, training_client_id, started_at, reason, doc)
  values (ctx->>'source', (ctx->>'training')::uuid, (ctx->>'started_at')::timestamptz, why, what);
$$;

-- Applies one change { client_id, at, set: {field: value}, was: {field: value} } to a row of tbl.
-- No "was" means a new row. Returns the row's id, or null if the change became an issue.
create function private.sync_row(tbl text, fields text[], parent_col text, parent_id bigint, can_add boolean, ch jsonb, ctx jsonb)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  cid      uuid := (ch->>'client_id')::uuid;
  at       timestamptz := coalesce((ch->>'at')::timestamptz, (ctx->>'at')::timestamptz, now());  -- else the batch's time
  incoming jsonb := coalesce(ch->'set', '{}'::jsonb);
  was      jsonb := ch->'was';
  cur      jsonb;
  rid      bigint;
  f        text;
  nv       jsonb;
  accept   jsonb := '{}'::jsonb;
  kept     jsonb := '{}'::jsonb;
  lost     jsonb := '{}'::jsonb;
  cols     text;
begin
  if cid is null then raise exception 'a change without client_id'; end if;
  execute format('select to_jsonb(t) from public.%I t where t.client_id = $1', tbl) into cur using cid;

  if cur is null then
    if was is not null or private.is_deleted(cid) then
      perform private.add_issue(ctx, 'It was changed on one device after being removed on the other.',
        jsonb_build_object('kind', 'removed', 'table', tbl, 'change', ch));
      return null;
    end if;
    if not can_add then
      perform private.add_issue(ctx, 'The training was discarded on the phone.',
        jsonb_build_object('kind', 'discarded', 'table', tbl, 'change', ch));
      return null;
    end if;
    -- only the fields sent; the others get their defaults
    cols := (select string_agg(quote_ident(x), ', ') from unnest(fields) x where incoming ? x);
    if cols is null then raise exception 'new row % without fields', cid; end if;
    if parent_col is null then
      execute format('insert into public.%I (client_id, changed_at, %s) select $1, $2, %s
        from jsonb_populate_record(null::public.%I, $3) returning id', tbl, cols, cols, tbl)
        into rid using cid, at, incoming;
    else
      execute format('insert into public.%I (client_id, changed_at, %I, %s) select $1, $2, $4, %s
        from jsonb_populate_record(null::public.%I, $3) returning id', tbl, parent_col, cols, cols, tbl)
        into rid using cid, at, incoming, parent_id;
    end if;
    return rid;
  end if;

  rid := (cur->>'id')::bigint;
  if parent_col is not null and (cur->>parent_col)::bigint is distinct from parent_id then
    raise exception 'row % belongs to another parent', cid;
  end if;
  foreach f in array fields loop
    continue when not incoming ? f;
    nv := private.norm(tbl, f, incoming->f);
    continue when nv is not distinct from cur->f;                          -- already so
    if was ? f and private.norm(tbl, f, was->f) is not distinct from cur->f then
      accept := accept || jsonb_build_object(f, nv);                       -- nobody else changed it
    elsif cur->>'changed_at' is null or at >= (cur->>'changed_at')::timestamptz then
      accept := accept || jsonb_build_object(f, nv);                       -- changed on both: newer is saved,
      kept := kept || jsonb_build_object(f, nv);                           -- the other kept as an issue
      lost := lost || jsonb_build_object(f, cur->f);
    else
      kept := kept || jsonb_build_object(f, cur->f);
      lost := lost || jsonb_build_object(f, nv);
    end if;
  end loop;

  if accept <> '{}'::jsonb then
    cols := (select string_agg(quote_ident(k), ', ') from jsonb_object_keys(accept) k);
    execute format('update public.%I t set (%s) = (select %s from jsonb_populate_record(null::public.%I, $1)),
      changed_at = greatest(t.changed_at, $2) where t.id = $3', tbl, cols, cols, tbl)
      using accept, at, rid;
  end if;
  if lost <> '{}'::jsonb then
    perform private.add_issue(ctx, 'It was changed on two devices at the same time.',
      jsonb_build_object('kind', 'conflict', 'table', tbl, 'client_id', cid, 'row', cur, 'saved', kept, 'not_saved', lost));
  end if;
  return rid;
end;
$$;

revoke execute on function private.norm(text, text, jsonb), private.add_issue(jsonb, text, jsonb),
  private.sync_row(text, text[], text, bigint, boolean, jsonb, jsonb) from public, anon;
grant  execute on function private.norm(text, text, jsonb), private.add_issue(jsonb, text, jsonb),
  private.sync_row(text, text[], text, bigint, boolean, jsonb, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- sync_training(doc)
--
-- doc (format v 1):
--   { v: 1, batch_id, source,
--     training: { client_id, at (when the batch was made; rows without their own "at" use it), set: { started_at, ended_at, note, plan_id, archived }, was: {...} },
--     items:    [{ client_id, at, set: { position, kind, exercise_id, break_seconds, break_started_at,
--                                         started_at, ended_at, note }, was: {...} }],
--     sets:     [{ client_id, item: <item client_id>, at,
--                  set: { position, value, weight_kg, continues, is_break }, was: {...} }],
--     deleted:  [{ client_id, was: {...} }] }                  -- items or sets removed on the device
-- In a change, "set" holds only the fields that changed and "was" their values
-- before; a new row has no "was". Removals are applied last.
--
-- Returns { status: 'saved', id, revision, issues } or { status: 'parked', issue_id }.
-- Later formats (v 2, ...) are added here, and older ones keep being accepted.
-- ---------------------------------------------------------------------------
create function public.sync_training(doc jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  t_fields  constant text[] := array['started_at', 'ended_at', 'note', 'plan_id', 'archived'];
  i_fields  constant text[] := array['position', 'kind', 'exercise_id', 'break_seconds', 'break_started_at',
                                     'started_at', 'ended_at', 'note'];
  s_fields  constant text[] := array['position', 'value', 'weight_kg', 'continues', 'is_break'];
  tch       jsonb;
  ctx       jsonb;
  tid       bigint;
  rev       bigint;
  can_add   boolean;
  ch        jsonb;
  iid       bigint;
  r         jsonb;
  f         text;
  first_issue bigint;
  issue     bigint;
  started   timestamptz;
  why       text;
  err_state text;
  err_constraint text;
begin
  select coalesce(max(id), 0) into first_issue from public.sync_issues;
  begin
    if coalesce(doc->>'v', '') <> '1' then
      raise exception 'unsupported format %', coalesce(doc->>'v', 'none') using errcode = 'RP001';
    end if;
    tch := doc->'training';
    if private.batch_seen((doc->>'batch_id')::uuid) then                   -- sent again: already applied
      select t.id, t.revision into tid, rev from public.trainings t where t.client_id = (tch->>'client_id')::uuid;
      return jsonb_build_object('status', 'saved', 'id', tid, 'revision', rev, 'issues', 0);
    end if;

    -- A plan deleted meanwhile (or not the caller's) is dropped instead of failing the save.
    if tch->'set' ? 'plan_id' then
      tch := jsonb_set(tch, '{set,plan_id}',
        coalesce((select to_jsonb(p.id) from public.plans p where p.id = (tch->'set'->>'plan_id')::bigint), 'null'::jsonb));
    end if;
    select t.id, t.archived, t.started_at into tid, can_add, started
      from public.trainings t where t.client_id = (tch->>'client_id')::uuid;
    if tid is null and tch->'set' is null then
      raise exception 'training % is unknown', tch->>'client_id';
    end if;
    -- New rows for a training discarded on the phone would never be seen (unless this brings it back).
    can_add := not coalesce(can_add, false) or (tch->'set'->>'archived')::boolean is false;
    ctx := jsonb_build_object('at', tch->>'at', 'source', left(coalesce(nullif(doc->>'source', ''), 'unknown'), 40),
      'training', tch->>'client_id', 'started_at', coalesce(started, (tch->'set'->>'started_at')::timestamptz));

    tid := private.sync_row('trainings', t_fields, null, null, true, tch, ctx);
    if tid is null then
      raise exception 'training % could not be saved', tch->>'client_id';
    end if;

    for ch in select value from jsonb_array_elements(coalesce(doc->'items', '[]'::jsonb)) loop
      perform private.sync_row('training_items', i_fields, 'training_id', tid, can_add, ch, ctx);
    end loop;

    for ch in select value from jsonb_array_elements(coalesce(doc->'sets', '[]'::jsonb)) loop
      select i.id into iid from public.training_items i
        where i.client_id = (ch->>'item')::uuid and i.training_id = tid;
      if iid is null then
        perform private.add_issue(ctx, 'The exercise was removed from the training on the other device.',
          jsonb_build_object('kind', 'removed', 'table', 'sets', 'change', ch));
      else
        perform private.sync_row('sets', s_fields, 'item_id', iid, can_add, ch, ctx);
      end if;
    end loop;

    -- Removals. What the other device changed or logged meanwhile is kept as an issue.
    for ch in select value from jsonb_array_elements(coalesce(doc->'deleted', '[]'::jsonb)) loop
      perform private.mark_deleted(array[(ch->>'client_id')::uuid]);
      select to_jsonb(s) into r from public.sets s
        join public.training_items i on i.id = s.item_id
        where s.client_id = (ch->>'client_id')::uuid and i.training_id = tid;
      if r is not null then
        if exists (select 1 from jsonb_object_keys(coalesce(ch->'was', '{}'::jsonb)) k
                   where k = any (s_fields) and private.norm('sets', k, ch->'was'->k) is distinct from r->k) then
          perform private.add_issue(ctx, 'It was removed on one device after being changed on the other.',
            jsonb_build_object('kind', 'removed_changed', 'table', 'sets', 'row', r));
        end if;
        delete from public.sets where id = (r->>'id')::bigint;
        continue;
      end if;
      select to_jsonb(i) into r from public.training_items i
        where i.client_id = (ch->>'client_id')::uuid and i.training_id = tid;
      if r is not null then
        -- sets of it this removal did not know about (logged on the other device)
        if exists (select 1 from public.sets s where s.item_id = (r->>'id')::bigint and not s.is_break
                   and s.client_id not in (select (value->>'client_id')::uuid
                                           from jsonb_array_elements(coalesce(doc->'deleted', '[]'::jsonb)))) then
          perform private.add_issue(ctx, 'The exercise was removed on one device while sets were logged on the other.',
            jsonb_build_object('kind', 'removed_with_sets', 'table', 'training_items', 'row', r,
              'sets', (select jsonb_agg(to_jsonb(s) order by s.position) from public.sets s where s.item_id = (r->>'id')::bigint)));
        end if;
        perform private.mark_deleted(array(select s.client_id from public.sets s where s.item_id = (r->>'id')::bigint));
        delete from public.training_items where id = (r->>'id')::bigint;
      end if;
    end loop;

    update public.trainings t set revision = t.revision + 1 where t.id = tid returning t.revision into rev;
    return jsonb_build_object('status', 'saved', 'id', tid, 'revision', rev,
      'issues', (select count(*) from public.sync_issues where id > first_issue));

  exception when others then
    get stacked diagnostics err_state = returned_sqlstate, err_constraint = constraint_name;
    -- Worth trying again later: the device keeps the batch and sends it again.
    if left(err_state, 2) in ('08', '40', '53', '55', '57') then raise; end if;

    why := case
      when err_state = 'RP001' then 'This version of the watch app does not match this version of Reps.'
      when err_constraint = 'trainings_one_in_progress' then 'Another training was already in progress.'
      when err_state = '23503' then 'An exercise in it no longer exists.'
      else 'It could not be saved.'
    end;
    begin
      started := coalesce(started, (doc->'training'->'set'->>'started_at')::timestamptz);
    exception when others then
      started := null;
    end;
    insert into public.sync_issues (source, training_client_id, started_at, reason, error, doc)
    values (
      left(coalesce(nullif(doc->>'source', ''), 'unknown'), 40),
      case when doc->'training'->>'client_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then (doc->'training'->>'client_id')::uuid end,
      started, why, left(err_state || ': ' || sqlerrm, 1000), doc
    )
    returning id into issue;
    begin
      perform private.batch_seen((doc->>'batch_id')::uuid);                -- sent again: not kept twice
    exception when others then
      null;
    end;
    return jsonb_build_object('status', 'parked', 'issue_id', issue);
  end;
end;
$$;
revoke execute on function public.sync_training(jsonb) from public, anon;
grant  execute on function public.sync_training(jsonb) to authenticated;

commit;
