-- 0022: a finished training can count towards the week before (its weekly goals).
-- For a training done on a Monday that belongs to the last week, say. Only the
-- weekly goals follow it (Home's rings, the plan screen, the AI app's weekly
-- progress); everywhere else it stays on the day it was done.
--
-- * trainings.counts_previous_week: false unless set (also for older apps and
--   the watch, which do not send it).
-- * sync_training accepts it like the other fields of a training. The function
--   below is 0019's with only that field added.

alter table public.trainings add column counts_previous_week boolean not null default false;
grant insert (counts_previous_week) on public.trainings to authenticated;
grant update (counts_previous_week) on public.trainings to authenticated;

-- ---------------------------------------------------------------------------
-- sync_training(doc)
--
-- doc (format v 1):
--   { v: 1, batch_id, source,
--     training: { client_id, at (when the batch was made; rows without their own "at" use it), set: { started_at, ended_at, note, plan_id, archived, counts_previous_week }, was: {...} },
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
create or replace function public.sync_training(doc jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  t_fields  constant text[] := array['started_at', 'ended_at', 'note', 'plan_id', 'archived', 'counts_previous_week'];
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
