-- Reps: a set can continue the previous one (e.g. the weight changed mid-set).
-- It is stored as its own row but counted together with the set before it.

begin;

alter table public.sets add column continues boolean not null default false;

commit;
