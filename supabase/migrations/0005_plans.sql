-- Reps: training plans. A plan is a private list of exercises with optional
-- targets (sets, a reps/seconds range, weight). A training can follow one.

begin;

create table public.plans (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null check (length(trim(name)) between 1 and 60),
  abbr       text not null check (length(abbr) between 1 and 2),
  color      text not null default '#686a6e' check (color ~ '^#[0-9a-fA-F]{6}$'),
  note       text check (length(note) <= 1000),
  created_at timestamptz not null default now()
);
create index plans_user_idx on public.plans (user_id);

create table public.plan_items (
  id          bigint generated always as identity primary key,
  plan_id     bigint not null references public.plans (id) on delete cascade,
  position    integer not null,
  exercise_id bigint not null references public.exercises (id),
  sets        smallint check (sets between 1 and 20),
  value_min   integer check (value_min >= 0),   -- reps or seconds
  value_max   integer check (value_max >= 0),
  weight_kg   numeric(6, 2) check (weight_kg >= 0),
  note        text check (length(note) <= 200),
  check (value_min is null or value_max is null or value_max >= value_min)
);
create index plan_items_plan_idx on public.plan_items (plan_id, position);
create index plan_items_exercise_idx on public.plan_items (exercise_id);

-- The plan a training follows; picked and changed on the training screen.
alter table public.trainings
  add column plan_id bigint references public.plans (id) on delete set null;
create index trainings_plan_idx on public.trainings (plan_id);

revoke all on public.plans, public.plan_items from anon, authenticated;
grant select, delete on public.plans to authenticated;
grant insert (name, abbr, color, note) on public.plans to authenticated;
grant update (name, abbr, color, note) on public.plans to authenticated;
grant select, insert, update, delete on public.plan_items to authenticated;
grant insert (plan_id) on public.trainings to authenticated;
grant update (plan_id) on public.trainings to authenticated;

alter table public.plans      enable row level security;
alter table public.plan_items enable row level security;

create policy "plans: own" on public.plans
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create function public.owns_plan(p_plan_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.plans p
    where p.id = p_plan_id and p.user_id = (select auth.uid())
  );
$$;
revoke execute on function public.owns_plan(bigint) from public, anon;
grant  execute on function public.owns_plan(bigint) to authenticated;

create policy "plan_items: own" on public.plan_items
  for all to authenticated
  using (public.owns_plan(plan_id))
  with check (public.owns_plan(plan_id));

-- A training may only follow one of its owner's plans.
create function public.check_training_plan()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.plan_id is not null and not exists (
    select 1 from public.plans p where p.id = new.plan_id and p.user_id = new.user_id
  ) then
    raise exception 'plan % does not belong to this user', new.plan_id;
  end if;
  return new;
end;
$$;
revoke execute on function public.check_training_plan() from public, anon, authenticated;

create trigger trainings_check_plan
  before insert or update of plan_id on public.trainings
  for each row execute function public.check_training_plan();

commit;
