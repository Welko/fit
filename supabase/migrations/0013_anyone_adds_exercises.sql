-- Reps: every signed-in user can add an exercise, but not one that already
-- exists (names are unique, ignoring case and surrounding spaces). Whoever
-- added an exercise can also edit it and give it a photo; editors can edit all.
-- Archiving and deleting stay with the admin.

begin;

create unique index exercises_name_unique on public.exercises (lower(btrim(name)));

drop policy "exercises: editors insert" on public.exercises;
create policy "exercises: insert own" on public.exercises
  for insert to authenticated
  with check (created_by = (select auth.uid()));

drop policy "exercises: editors update" on public.exercises;
create policy "exercises: editors or creator update" on public.exercises
  for update to authenticated
  using ((select public.is_editor()) or created_by = (select auth.uid()))
  with check ((select public.is_editor()) or created_by = (select auth.uid()));

-- Photos are stored as <exercise id>/<time>.jpg.
drop policy "exercise-images: editors insert" on storage.objects;
create policy "exercise-images: editors or exercise creator insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'exercise-images' and (
    (select public.is_editor()) or exists (
      select 1 from public.exercises e
      where e.id::text = split_part(objects.name, '/', 1) and e.created_by = (select auth.uid()))));

commit;
