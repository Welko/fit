-- Reps: initial schema
-- Run once in the Supabase SQL editor (or via the Supabase CLI).
-- Everything is protected by Row Level Security; the browser talks to the
-- database directly with the publishable key + the user's session.

begin;

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------
create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  is_editor    boolean not null default false,
  colour_blind boolean not null default false,
  created_at   timestamptz not null default now()
);

-- Create a profile row whenever an auth user is created (invite or sign-up).
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill users that already exist (e.g. if you invited yourself first).
insert into public.profiles (id) select id from auth.users on conflict (id) do nothing;

-- Helper used by policies. security definer so it can read profiles
-- regardless of the caller's RLS.
create function public.is_editor()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.is_editor from public.profiles p where p.id = (select auth.uid())),
    false
  );
$$;

-- ---------------------------------------------------------------------------
-- Categories (admin-managed)
-- ---------------------------------------------------------------------------
create table public.categories (
  id       smallint generated always as identity primary key,
  name     text not null unique,
  color    text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  color_cb text not null check (color_cb ~ '^#[0-9a-fA-F]{6}$'),
  sort     integer not null default 0
);

insert into public.categories (name, color, color_cb, sort) values
  ('Chest',     '#5b8fd6', '#257de0', 1),
  ('Back',      '#e08a5c', '#f47230', 2),
  ('Legs',      '#2a9d8f', '#00b894', 3),
  ('Shoulders', '#5f9e63', '#008a17', 4),
  ('Biceps',    '#d9a93f', '#f2a600', 5),
  ('Triceps',   '#d98aab', '#ee7fac', 6);

-- ---------------------------------------------------------------------------
-- Exercises (shared; editors insert/update; admin archives/deletes)
-- ---------------------------------------------------------------------------
create table public.exercises (
  id          bigint generated always as identity primary key,
  name        text not null check (length(trim(name)) between 1 and 100),
  category_id smallint not null references public.categories (id),
  measure     text not null default 'reps' check (measure in ('reps', 'time')),
  image_path  text,
  archived    boolean not null default false,
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index exercises_category_idx on public.exercises (category_id);

-- ---------------------------------------------------------------------------
-- Favourites (per user)
-- ---------------------------------------------------------------------------
create table public.favourites (
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  exercise_id bigint not null references public.exercises (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, exercise_id)
);
create index favourites_exercise_idx on public.favourites (exercise_id);

-- ---------------------------------------------------------------------------
-- Trainings (private per user)
-- ---------------------------------------------------------------------------
create table public.trainings (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  started_at timestamptz not null default now(),
  ended_at   timestamptz,
  archived   boolean not null default false,
  check (ended_at is null or ended_at >= started_at)
);
create index trainings_user_started_idx on public.trainings (user_id, started_at desc);
-- At most one in-progress training per user.
create unique index trainings_one_in_progress on public.trainings (user_id) where ended_at is null;

create table public.training_items (
  id            bigint generated always as identity primary key,
  training_id   bigint not null references public.trainings (id) on delete cascade,
  position      integer not null,
  kind          text not null check (kind in ('exercise', 'break')),
  exercise_id   bigint references public.exercises (id),
  break_seconds integer check (break_seconds >= 0),
  note          text check (length(note) <= 500),
  check (
    (kind = 'exercise' and exercise_id is not null and break_seconds is null) or
    (kind = 'break'    and exercise_id is null     and break_seconds is not null)
  )
);
create index training_items_training_idx on public.training_items (training_id, position);
create index training_items_exercise_idx on public.training_items (exercise_id);

create table public.sets (
  id        bigint generated always as identity primary key,
  item_id   bigint not null references public.training_items (id) on delete cascade,
  position  integer not null,
  value     integer not null check (value >= 0),          -- reps or seconds
  weight_kg numeric(6, 2) check (weight_kg >= 0)
);
create index sets_item_idx on public.sets (item_id, position);

-- ---------------------------------------------------------------------------
-- Privileges. Revoke everything from the API roles, then grant only what the
-- app needs. Column-level grants enforce "users cannot change is_editor",
-- "editors cannot archive exercises", etc. Nothing is granted to anon.
-- ---------------------------------------------------------------------------
revoke all on public.profiles, public.categories, public.exercises, public.favourites,
              public.trainings, public.training_items, public.sets
  from anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.is_editor() from public, anon;
grant execute on function public.is_editor() to authenticated;

grant select                           on public.profiles   to authenticated;
grant update (colour_blind)            on public.profiles   to authenticated;

grant select                           on public.categories to authenticated;

grant select                           on public.exercises  to authenticated;
grant insert (name, category_id, measure, image_path) on public.exercises to authenticated;
grant update (name, category_id, measure, image_path) on public.exercises to authenticated;

grant select, insert, delete           on public.favourites to authenticated;

grant select                           on public.trainings  to authenticated;
grant insert (started_at, ended_at)    on public.trainings  to authenticated;
grant update (started_at, ended_at, archived) on public.trainings to authenticated;

grant select, insert, update, delete   on public.training_items to authenticated;
grant select, insert, update, delete   on public.sets           to authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles       enable row level security;
alter table public.categories     enable row level security;
alter table public.exercises      enable row level security;
alter table public.favourites     enable row level security;
alter table public.trainings      enable row level security;
alter table public.training_items enable row level security;
alter table public.sets           enable row level security;

-- profiles: own row only
create policy "profiles: read own" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "profiles: update own" on public.profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- categories: read-only
create policy "categories: read" on public.categories
  for select to authenticated using (true);

-- exercises: everyone reads, editors write
create policy "exercises: read" on public.exercises
  for select to authenticated using (true);
create policy "exercises: editors insert" on public.exercises
  for insert to authenticated
  with check ((select public.is_editor()) and created_by = (select auth.uid()));
create policy "exercises: editors update" on public.exercises
  for update to authenticated
  using ((select public.is_editor())) with check ((select public.is_editor()));

-- favourites: own rows
create policy "favourites: read own" on public.favourites
  for select to authenticated using (user_id = (select auth.uid()));
create policy "favourites: insert own" on public.favourites
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "favourites: delete own" on public.favourites
  for delete to authenticated using (user_id = (select auth.uid()));

-- trainings: own rows, no delete
create policy "trainings: read own" on public.trainings
  for select to authenticated using (user_id = (select auth.uid()));
create policy "trainings: insert own" on public.trainings
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "trainings: update own" on public.trainings
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- training_items / sets: only through a training you own
create function public.owns_training(p_training_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.trainings t
    where t.id = p_training_id and t.user_id = (select auth.uid())
  );
$$;

create function public.owns_item(p_item_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.training_items i
    join public.trainings t on t.id = i.training_id
    where i.id = p_item_id and t.user_id = (select auth.uid())
  );
$$;

revoke execute on function public.owns_training(bigint), public.owns_item(bigint) from public, anon;
grant  execute on function public.owns_training(bigint), public.owns_item(bigint) to authenticated;

create policy "training_items: own" on public.training_items
  for all to authenticated
  using (public.owns_training(training_id))
  with check (public.owns_training(training_id));

create policy "sets: own" on public.sets
  for all to authenticated
  using (public.owns_item(item_id))
  with check (public.owns_item(item_id));

-- ---------------------------------------------------------------------------
-- Storage: exercise images (private bucket; signed-in users read, editors write)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('exercise-images', 'exercise-images', false, 1048576, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "exercise-images: read" on storage.objects
  for select to authenticated
  using (bucket_id = 'exercise-images');
create policy "exercise-images: editors insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'exercise-images' and (select public.is_editor()));
create policy "exercise-images: editors update" on storage.objects
  for update to authenticated
  using (bucket_id = 'exercise-images' and (select public.is_editor()))
  with check (bucket_id = 'exercise-images' and (select public.is_editor()));

-- ---------------------------------------------------------------------------
-- Keep-alive: a tiny function the scheduled GitHub Action calls via the API.
-- Callable by anon so the workflow only needs the publishable key; it
-- returns nothing sensitive.
-- ---------------------------------------------------------------------------
create function public.ping()
returns text
language sql
stable
set search_path = ''
as $$ select 'pong'::text; $$;
revoke execute on function public.ping() from public;
grant  execute on function public.ping() to anon, authenticated;

commit;
