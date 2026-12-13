-- Reps: rest_seconds (0012) is replaced by break rows (0014) and no longer read or
-- written by the app. save_training() still turns a rest_seconds key sent by an
-- old app into a break row; it does not use the column.

begin;

alter table public.sets drop column rest_seconds;

commit;
