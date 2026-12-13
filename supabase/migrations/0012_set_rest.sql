-- Reps: a break between two sets of an exercise is kept on the set after it,
-- as the rest taken before that set. save_training() stores it too.

begin;

alter table public.sets add column rest_seconds integer check (rest_seconds >= 0);

create or replace function public.save_training(doc jsonb)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  tid  bigint;
  item jsonb;
  iid  bigint;
  ipos integer := 0;
  s    jsonb;
  spos integer;
begin
  insert into public.trainings (client_id, started_at, ended_at, note, plan_id, archived)
  values (
    (doc->>'client_id')::uuid,
    (doc->>'started_at')::timestamptz,
    (doc->>'ended_at')::timestamptz,
    nullif(doc->>'note', ''),
    -- a plan deleted meanwhile (or not the caller's) is dropped instead of failing the save
    (select p.id from public.plans p where p.id = (doc->>'plan_id')::bigint),
    coalesce((doc->>'archived')::boolean, false)
  )
  on conflict (client_id) do update set
    started_at = excluded.started_at,
    ended_at   = excluded.ended_at,
    note       = excluded.note,
    plan_id    = excluded.plan_id,
    archived   = excluded.archived
  returning id into tid;

  delete from public.training_items where training_id = tid;
  for item in select value from jsonb_array_elements(coalesce(doc->'items', '[]'::jsonb)) loop
    ipos := ipos + 1;
    insert into public.training_items
      (training_id, position, kind, exercise_id, break_seconds, break_started_at, started_at, ended_at, note)
    values (
      tid, ipos, item->>'kind',
      (item->>'exercise_id')::bigint,
      (item->>'break_seconds')::integer,
      (item->>'break_started_at')::timestamptz,
      (item->>'started_at')::timestamptz,
      (item->>'ended_at')::timestamptz,
      nullif(item->>'note', '')
    )
    returning id into iid;
    spos := 0;
    for s in select value from jsonb_array_elements(coalesce(item->'sets', '[]'::jsonb)) loop
      spos := spos + 1;
      insert into public.sets (item_id, position, value, weight_kg, continues, rest_seconds)
      values (iid, spos, (s->>'value')::integer, (s->>'weight_kg')::numeric, coalesce((s->>'continues')::boolean, false),
              (s->>'rest_seconds')::integer);
    end loop;
  end loop;

  return tid;
end;
$$;

commit;
