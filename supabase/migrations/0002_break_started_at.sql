-- Reps: running breaks.
-- A running break has break_started_at and no break_seconds yet, so its
-- timer survives a reload or a switch to another device.

begin;

alter table public.training_items add column break_started_at timestamptz;

alter table public.training_items drop constraint training_items_check;
alter table public.training_items add constraint training_items_kind_fields check (
  (kind = 'exercise' and exercise_id is not null
    and break_seconds is null and break_started_at is null) or
  (kind = 'break' and exercise_id is null
    and (break_seconds is not null or break_started_at is not null))
);

commit;
