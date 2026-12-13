-- Reps: who added an exercise is no longer visible to other users. The app
-- asks my_exercise_ids() for the exercises the caller added (they may edit
-- those). The policies still check created_by; only reading it is revoked.
--
-- Also (Supabase security advisor): the helpers used by policies move to a
-- schema the API does not expose, so they cannot be called as /rpc/... .

begin;

revoke select on public.exercises from authenticated;
grant select (id, name, category_id, measure, image_path, archived, created_at)
  on public.exercises to authenticated;

create function public.my_exercise_ids()
returns setof bigint
language sql
stable
security definer
set search_path = ''
as $$
  select e.id from public.exercises e where e.created_by = (select auth.uid());
$$;
revoke execute on function public.my_exercise_ids() from public, anon;
grant  execute on function public.my_exercise_ids() to authenticated;

-- Policies keep pointing at the same functions after the move.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;
alter function public.is_editor()            set schema private;
alter function public.owns_training(bigint)  set schema private;
alter function public.owns_item(bigint)      set schema private;
alter function public.owns_plan(bigint)      set schema private;

-- The photo policy (0013) read created_by itself, which callers no longer may.
create function private.added_exercise(p_exercise_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.exercises e
    where e.id::text = p_exercise_id and e.created_by = (select auth.uid())
  );
$$;
revoke execute on function private.added_exercise(text) from public, anon;
grant  execute on function private.added_exercise(text) to authenticated;

drop policy "exercise-images: editors or exercise creator insert" on storage.objects;
create policy "exercise-images: editors or exercise creator insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'exercise-images' and (
    (select private.is_editor()) or private.added_exercise(split_part(objects.name, '/', 1))));

commit;
