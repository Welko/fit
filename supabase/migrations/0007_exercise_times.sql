-- Reps: each exercise in a training has a start and end time. The app fills
-- them in (start when the exercise is added, end when the next one starts),
-- and both can be edited. Breaks keep their own break_started_at/break_seconds.

begin;

alter table public.training_items
  add column started_at timestamptz,
  add column ended_at   timestamptz;

alter table public.training_items add constraint training_items_times check (
  (kind = 'exercise' or (started_at is null and ended_at is null)) and
  (started_at is null or ended_at is null or ended_at >= started_at)
);

commit;
