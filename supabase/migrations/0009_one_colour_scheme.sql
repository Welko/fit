-- Reps: one colour scheme. The colour-blind colours become the only colours,
-- and the per-user colour-blind setting goes away.
-- Run in two steps: the update before deploying the app that no longer reads
-- color_cb / colour_blind, the drops after.

begin;
update public.categories set color = color_cb;
commit;

begin;
alter table public.categories drop column color_cb;
alter table public.profiles drop column colour_blind;
commit;
