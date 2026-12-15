-- Reps: plans can be made and changed without a connection.
--
-- * Every plan gets a client id where it is made (like trainings and their
--   rows), so the phone can keep it until the server can be reached.
-- * save_plan(doc) saves a plan with all its items in one go: another device
--   never sees half a plan, and sending the same plan twice (because the answer
--   got lost on the way back) updates it instead of making a second one.
-- Plans made elsewhere (the MCP server) get a client id by default.

begin;

alter table public.plans add column client_id uuid not null default gen_random_uuid();
create unique index plans_client_id_idx on public.plans (client_id);
grant insert (client_id) on public.plans to authenticated;

-- doc: { client_id, name, abbr, color, note,
--        items: [{ exercise_id, sets, sets_max, value_min, value_max, weight_kg, note }] }
-- Returns the plan's id. Runs as the caller, so RLS and every check on plans
-- and plan_items apply. A client id of someone else's plan fails (it is
-- invisible, so the insert hits the unique index).
create function public.save_plan(doc jsonb)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  cid uuid := (doc->>'client_id')::uuid;
  pid bigint;
begin
  if cid is null then
    raise exception 'save_plan: client_id is required';
  end if;
  update public.plans
     set name = doc->>'name', abbr = doc->>'abbr', color = coalesce(doc->>'color', color),
         note = nullif(btrim(doc->>'note'), '')
   where client_id = cid
  returning id into pid;
  if pid is null then
    insert into public.plans (client_id, name, abbr, color, note)
    values (cid, doc->>'name', doc->>'abbr', coalesce(doc->>'color', '#686a6e'), nullif(btrim(doc->>'note'), ''))
    returning id into pid;
  end if;
  delete from public.plan_items where plan_id = pid;
  insert into public.plan_items (plan_id, position, exercise_id, sets, sets_max, value_min, value_max, weight_kg, note)
  select pid, t.ord, (t.i->>'exercise_id')::bigint, (t.i->>'sets')::smallint, (t.i->>'sets_max')::smallint,
         (t.i->>'value_min')::integer, (t.i->>'value_max')::integer, (t.i->>'weight_kg')::numeric,
         nullif(btrim(t.i->>'note'), '')
    from jsonb_array_elements(coalesce(doc->'items', '[]'::jsonb)) with ordinality as t(i, ord);
  return pid;
end;
$$;
revoke execute on function public.save_plan(jsonb) from public, anon;
grant  execute on function public.save_plan(jsonb) to authenticated;

commit;
