-- Reps: a plan target can have a range of sets (e.g. 3–4). `sets` is the
-- lower end (or the only number), `sets_max` the upper end.

begin;

alter table public.plan_items add column sets_max smallint check (sets_max between 1 and 20);
alter table public.plan_items add constraint plan_items_sets_range check (sets is null or sets_max is null or sets_max >= sets);

commit;
