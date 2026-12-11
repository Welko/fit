-- Reps: weekly goals, as a number of sets per category. Private per user.

begin;

create table public.weekly_goals (
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  category_id smallint not null references public.categories (id) on delete cascade,
  sets        smallint not null check (sets between 1 and 200),
  primary key (user_id, category_id)
);
create index weekly_goals_category_idx on public.weekly_goals (category_id);

revoke all on public.weekly_goals from anon, authenticated;
grant select, insert, update, delete on public.weekly_goals to authenticated;

alter table public.weekly_goals enable row level security;

create policy "weekly_goals: own" on public.weekly_goals
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

commit;
