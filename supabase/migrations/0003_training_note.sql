-- Reps: a note per training (e.g. "came late today", "other gym").

begin;

alter table public.trainings
  add column note text check (length(note) <= 1000);

grant insert (note) on public.trainings to authenticated;
grant update (note) on public.trainings to authenticated;

commit;
