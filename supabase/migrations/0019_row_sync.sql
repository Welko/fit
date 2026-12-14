-- Reps: saving row by row, so two devices (phone and watch) can log into the
-- same training without overwriting each other, and nothing is ever lost.
--
-- * Every item and set gets its own id, made on the device (client_id), and the
--   time it was last changed there (changed_at). sync_training() adds or updates
--   rows by that id; the newer change wins. Rows it is not sent stay as they are.
-- * Rows are only removed when a device lists them under "deleted". Their ids are
--   remembered (private.deleted_rows), so an older copy sent again later does not
--   bring them back.
-- * A save that cannot be applied (an unknown format, the training was discarded,
--   ...) is not lost: the whole document is kept in sync_issues, with the reason,
--   and the call still succeeds so the device can let go of it. The app shows
--   these under "Watch data issues".
-- * profiles.weight_step: the step for weights on the watch (default 1.25 kg).
--
-- save_training() (0010) stays for now, for phones that have not updated yet;
-- a later migration drops it once the app and the MCP server use sync_training().

begin;

-- ---------------------------------------------------------------------------
-- Row ids and change times
-- ---------------------------------------------------------------------------
alter table public.trainings add column changed_at timestamptz;
grant insert (changed_at) on public.trainings to authenticated;
grant update (changed_at) on public.trainings to authenticated;

alter table public.training_items
  add column client_id  uuid not null default gen_random_uuid(),
  add column changed_at timestamptz;
create unique index training_items_client_id_idx on public.training_items (client_id);

alter table public.sets
  add column client_id  uuid not null default gen_random_uuid(),
  add column changed_at timestamptz;
create unique index sets_client_id_idx on public.sets (client_id);

-- ---------------------------------------------------------------------------
-- Removed rows (not reachable through the API; only the helpers below use it)
-- ---------------------------------------------------------------------------
create table private.deleted_rows (
  user_id    uuid not null references auth.users (id) on delete cascade,
  client_id  uuid not null,
  deleted_at timestamptz not null default now(),
  primary key (user_id, client_id)
);
revoke all on private.deleted_rows from public, anon, authenticated;

create function private.mark_deleted(ids uuid[])
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.deleted_rows (user_id, client_id)
  select (select auth.uid()), id from unnest(ids) as id
  where (select auth.uid()) is not null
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
revoke execute on function private.mark_deleted(uuid[]), private.is_deleted(uuid) from public, anon;
grant  execute on function private.mark_deleted(uuid[]), private.is_deleted(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Saves that could not be applied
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
  doc                jsonb not null check (pg_column_size(doc) <= 1048576),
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
-- sync_training(doc)
--
-- doc (format v 1):
--   { v: 1, source, client_id, changed_at,
--     started_at?, ended_at?, note?, plan_id?, archived?,      -- left out: unchanged
--     items: [{ client_id, changed_at, position, kind, exercise_id, break_seconds,
--               break_started_at, started_at, ended_at, note,
--               sets: [{ client_id, changed_at, position, value, weight_kg, continues, is_break }] }],
--     deleted: [client_id, ...] }                               -- items or sets removed on the device
--
-- Returns { status: 'saved', id } or { status: 'parked', issue_id }.
-- Runs as the caller, so Row Level Security applies to every statement.
-- Later formats (v 2, ...) are added here, and older ones keep being accepted.
-- ---------------------------------------------------------------------------
create function public.sync_training(doc jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  tid       bigint;
  t_changed timestamptz;
  t_archived boolean;
  changed   timestamptz;
  item      jsonb;
  iid       bigint;
  i_training bigint;
  s         jsonb;
  issue     bigint;
  started   timestamptz;
  why       text;
  err_state text;
  err_constraint text;
begin
  begin
    if coalesce(doc->>'v', '') <> '1' then
      raise exception 'unsupported format %', coalesce(doc->>'v', 'none') using errcode = 'RP001';
    end if;
    changed := coalesce((doc->>'changed_at')::timestamptz, now());

    -- The training. Keys left out stay as they are; the newer change wins.
    select t.id, t.changed_at, t.archived into tid, t_changed, t_archived
      from public.trainings t where t.client_id = (doc->>'client_id')::uuid;
    if tid is null then
      insert into public.trainings (client_id, started_at, ended_at, note, plan_id, archived, changed_at)
      values (
        (doc->>'client_id')::uuid,
        (doc->>'started_at')::timestamptz,
        (doc->>'ended_at')::timestamptz,
        nullif(doc->>'note', ''),
        -- a plan deleted meanwhile (or not the caller's) is dropped instead of failing the save
        (select p.id from public.plans p where p.id = (doc->>'plan_id')::bigint),
        coalesce((doc->>'archived')::boolean, false),
        changed
      )
      returning id into tid;
      t_archived := false;
    else
      -- New rows for a training discarded on another device would never be seen.
      if t_archived and not coalesce((doc->>'archived')::boolean, false) then
        t_archived := true;
      else
        t_archived := false;
      end if;
      if doc ?| array['started_at', 'ended_at', 'note', 'plan_id', 'archived']
         and (t_changed is null or changed >= t_changed) then
        update public.trainings t set
          started_at = case when doc ? 'started_at' then (doc->>'started_at')::timestamptz else t.started_at end,
          ended_at   = case when doc ? 'ended_at'   then (doc->>'ended_at')::timestamptz   else t.ended_at end,
          note       = case when doc ? 'note'       then nullif(doc->>'note', '')          else t.note end,
          plan_id    = case when doc ? 'plan_id'
                         then (select p.id from public.plans p where p.id = (doc->>'plan_id')::bigint) else t.plan_id end,
          archived   = case when doc ? 'archived'   then (doc->>'archived')::boolean       else t.archived end,
          changed_at = changed
        where t.id = tid;
      end if;
    end if;

    -- Removed rows: remembered first, so that nothing below brings them back.
    -- The sets of a removed item are remembered too.
    if jsonb_typeof(doc->'deleted') = 'array' then
      perform private.mark_deleted(array(
        select value::uuid from jsonb_array_elements_text(doc->'deleted')
        union
        select s2.client_id from public.sets s2 join public.training_items i2 on i2.id = s2.item_id
        where i2.client_id in (select value::uuid from jsonb_array_elements_text(doc->'deleted'))));
      delete from public.sets where client_id in (select value::uuid from jsonb_array_elements_text(doc->'deleted'));
      delete from public.training_items where client_id in (select value::uuid from jsonb_array_elements_text(doc->'deleted'));
    end if;

    for item in select value from jsonb_array_elements(coalesce(doc->'items', '[]'::jsonb)) loop
      if private.is_deleted((item->>'client_id')::uuid) then
        -- Removed on another device: new sets for it are kept as an issue, not dropped.
        if exists (select 1 from jsonb_array_elements(coalesce(item->'sets', '[]'::jsonb)) x
                   where not private.is_deleted((x.value->>'client_id')::uuid)
                     and not exists (select 1 from public.sets s3 where s3.client_id = (x.value->>'client_id')::uuid)) then
          raise exception 'item % was removed', item->>'client_id' using errcode = 'RP003';
        end if;
        continue;
      end if;

      select i.id, i.training_id into iid, i_training
        from public.training_items i where i.client_id = (item->>'client_id')::uuid;
      if iid is null then
        if t_archived then raise exception 'training was discarded' using errcode = 'RP002'; end if;
        insert into public.training_items
          (client_id, changed_at, training_id, position, kind, exercise_id, break_seconds, break_started_at, started_at, ended_at, note)
        values (
          (item->>'client_id')::uuid,
          coalesce((item->>'changed_at')::timestamptz, changed),
          tid, (item->>'position')::integer, item->>'kind',
          (item->>'exercise_id')::bigint,
          (item->>'break_seconds')::integer,
          (item->>'break_started_at')::timestamptz,
          (item->>'started_at')::timestamptz,
          (item->>'ended_at')::timestamptz,
          nullif(item->>'note', '')
        )
        returning id into iid;
      elsif i_training <> tid then
        raise exception 'item % belongs to another training', item->>'client_id';
      else
        update public.training_items i set
          changed_at       = coalesce((item->>'changed_at')::timestamptz, changed),
          position         = (item->>'position')::integer,
          kind             = item->>'kind',
          exercise_id      = (item->>'exercise_id')::bigint,
          break_seconds    = (item->>'break_seconds')::integer,
          break_started_at = (item->>'break_started_at')::timestamptz,
          started_at       = (item->>'started_at')::timestamptz,
          ended_at         = (item->>'ended_at')::timestamptz,
          note             = nullif(item->>'note', '')
        where i.id = iid
          and (i.changed_at is null or coalesce((item->>'changed_at')::timestamptz, changed) >= i.changed_at);
      end if;

      for s in select value from jsonb_array_elements(coalesce(item->'sets', '[]'::jsonb)) loop
        continue when private.is_deleted((s->>'client_id')::uuid);
        if t_archived and not exists (select 1 from public.sets s4 where s4.client_id = (s->>'client_id')::uuid) then
          raise exception 'training was discarded' using errcode = 'RP002';
        end if;
        insert into public.sets as x (client_id, changed_at, item_id, position, value, weight_kg, continues, is_break)
        values (
          (s->>'client_id')::uuid,
          coalesce((s->>'changed_at')::timestamptz, changed),
          iid, (s->>'position')::integer, (s->>'value')::integer, (s->>'weight_kg')::numeric,
          coalesce((s->>'continues')::boolean, false), coalesce((s->>'is_break')::boolean, false)
        )
        on conflict (client_id) do update set
          changed_at = excluded.changed_at,
          position   = excluded.position,
          value      = excluded.value,
          weight_kg  = excluded.weight_kg,
          continues  = excluded.continues,
          is_break   = excluded.is_break
        where x.item_id = excluded.item_id
          and (x.changed_at is null or excluded.changed_at >= x.changed_at);
      end loop;
    end loop;

    return jsonb_build_object('status', 'saved', 'id', tid);

  exception when others then
    get stacked diagnostics err_state = returned_sqlstate, err_constraint = constraint_name;
    -- Worth trying again later: the device keeps it and sends it again.
    if left(err_state, 2) in ('08', '40', '53', '55', '57') then raise; end if;

    why := case
      when err_state = 'RP001' then 'This version of the watch app does not match this version of Reps.'
      when err_state = 'RP002' then 'The training was discarded on the phone.'
      when err_state = 'RP003' then 'The exercise was removed from the training on the phone.'
      when err_constraint = 'trainings_one_in_progress' then 'Another training was already in progress.'
      when err_state = '23503' then 'An exercise in it no longer exists.'
      else 'It could not be saved.'
    end;
    begin
      started := (doc->>'started_at')::timestamptz;
    exception when others then
      started := null;
    end;
    if started is null then
      begin
        select t.started_at into started from public.trainings t where t.client_id = (doc->>'client_id')::uuid;
      exception when others then
        started := null;
      end;
    end if;
    insert into public.sync_issues (source, training_client_id, started_at, reason, error, doc)
    values (
      left(coalesce(nullif(doc->>'source', ''), 'unknown'), 40),
      case when doc->>'client_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then (doc->>'client_id')::uuid end,
      started, why, left(err_state || ': ' || sqlerrm, 1000), doc
    )
    returning id into issue;
    return jsonb_build_object('status', 'parked', 'issue_id', issue);
  end;
end;
$$;
revoke execute on function public.sync_training(jsonb) from public, anon;
grant  execute on function public.sync_training(jsonb) to authenticated;

commit;
