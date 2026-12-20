-- Reps: the Garmin watch app.
--
-- * Connecting: the watch asks for a pairing (through the `watch` Edge Function)
--   and shows its 6-digit code; in Reps on the phone (Settings → Smart watches →
--   Add Garmin) the user types the code and taps Allow or Deny. On Allow, the Edge
--   Function gives the watch a normal login of that user (its own session, like
--   another phone), so the AI-app limits of 0017 do not apply to it.
--   Pairings live in private.watch_pairings (not reachable through the API); the
--   connected watches are listed in public.watches, where Disconnect ends the
--   watch's session.
-- * The watch reads through three functions instead of tables: its web
--   requests can only receive a JSON object, never a list. They run as the
--   caller, so Row Level Security applies exactly as in the app.
--     watch_data()             the weight step, exercises and plans
--     watch_training(training) one training with its exercises and sets
--                              (the one in progress when null)
--     watch_poll(training)     revisions only, asked every few seconds

begin;

-- ---------------------------------------------------------------------------
-- Connecting a watch
-- ---------------------------------------------------------------------------
create table private.watch_pairings (
  id         uuid primary key default gen_random_uuid(),   -- known only to the watch that asked
  code       text not null check (code ~ '^[0-9]{6}$'),
  name       text not null check (length(name) <= 60),     -- e.g. "Forerunner 970"
  created_at timestamptz not null default now(),
  status     text not null default 'waiting' check (status in ('waiting', 'allowed', 'denied', 'done')),
  user_id    uuid references auth.users (id) on delete cascade,
  answered_at timestamptz
);
create index watch_pairings_code_idx on private.watch_pairings (code) where status = 'waiting';
revoke all on private.watch_pairings from public, anon, authenticated;

-- Wrong codes typed, per user, against guessing.
create table private.watch_code_tries (
  user_id uuid not null references auth.users (id) on delete cascade,
  at      timestamptz not null default now()
);
revoke all on private.watch_code_tries from public, anon, authenticated;

create table public.watches (
  id           bigint generated always as identity primary key,
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name         text not null,
  session_id   uuid,                                       -- the watch's login (auth.sessions)
  connected_at timestamptz not null default now()
);
alter table public.watches enable row level security;
revoke all on public.watches from anon, authenticated;
grant select on public.watches to authenticated;
create policy "watches: read own" on public.watches
  for select to authenticated using (user_id = (select auth.uid()));

-- For the Edge Function only (service role): a new pairing with a code no other waiting one has.
create function public.watch_pair_start(p_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c text;
  pid uuid;
begin
  delete from private.watch_pairings where created_at < now() - interval '1 day';
  if (select count(*) from private.watch_pairings where created_at > now() - interval '10 minutes') >= 200 then
    raise exception 'too many pairings, try again in a few minutes';
  end if;
  loop
    c := lpad((floor(random() * 1000000))::int::text, 6, '0');
    exit when not exists (select 1 from private.watch_pairings p
                          where p.code = c and p.status = 'waiting' and p.created_at > now() - interval '10 minutes');
  end loop;
  insert into private.watch_pairings (code, name) values (c, left(coalesce(nullif(btrim(p_name), ''), 'Garmin watch'), 60))
  returning id into pid;
  return jsonb_build_object('id', pid, 'code', c, 'expires_in', 600);
end;
$$;

-- For the Edge Function only: where the pairing stands. 'allowed' comes with the user to log in.
create function public.watch_pair_status(p_id uuid)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select coalesce((
    select jsonb_build_object('status',
             case when p.status = 'waiting' and p.created_at < now() - interval '10 minutes' then 'expired' else p.status end,
             'user_id', case when p.status = 'allowed' then p.user_id end,
             'name', p.name)
    from private.watch_pairings p where p.id = p_id), '{"status": "expired"}'::jsonb);
$$;

-- For the Edge Function only: the watch got its login; remember it so it can be disconnected.
create function public.watch_pair_done(p_id uuid, p_session uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p private.watch_pairings;
begin
  update private.watch_pairings set status = 'done' where id = p_id and status = 'allowed' returning * into p;
  if p.id is null then raise exception 'pairing % is not allowed', p_id; end if;
  insert into public.watches (user_id, name, session_id) values (p.user_id, p.name, p_session);
end;
$$;

revoke execute on function public.watch_pair_start(text), public.watch_pair_status(uuid), public.watch_pair_done(uuid, uuid)
  from public, anon, authenticated;
grant  execute on function public.watch_pair_start(text), public.watch_pair_status(uuid), public.watch_pair_done(uuid, uuid)
  to service_role;

-- In Reps on the phone: the code the watch shows, then Allow or Deny. Returns the watch's name
-- (null for a code that is not waiting). Not for AI apps.
create function public.watch_pair_answer(p_code text, p_allow boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  p private.watch_pairings;
begin
  if uid is null then raise exception 'not logged in'; end if;
  if coalesce((select auth.jwt()) ->> 'client_id', '') <> '' then raise exception 'AI apps cannot connect watches'; end if;
  delete from private.watch_code_tries where at < now() - interval '10 minutes';
  if (select count(*) from private.watch_code_tries t where t.user_id = uid) >= 10 then
    raise exception 'Too many wrong codes. Try again in 10 minutes.';
  end if;
  update private.watch_pairings
     set status = case when p_allow then 'allowed' else 'denied' end, user_id = uid, answered_at = now()
   where code = btrim(p_code) and status = 'waiting' and created_at > now() - interval '10 minutes'
  returning * into p;
  if p.id is null then
    insert into private.watch_code_tries (user_id) values (uid);
    return null;
  end if;
  return p.name;
end;
$$;

-- Disconnect: the watch's login ends (it is asked to connect again); what it logged is kept.
create function public.disconnect_watch(p_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  w public.watches;
begin
  delete from public.watches where id = p_id and user_id = (select auth.uid()) returning * into w;
  if w.session_id is not null then
    delete from auth.sessions s where s.id = w.session_id and s.user_id = w.user_id;
  end if;
end;
$$;
revoke execute on function public.watch_pair_answer(text, boolean), public.disconnect_watch(bigint) from public, anon;
grant  execute on function public.watch_pair_answer(text, boolean), public.disconnect_watch(bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- Reading for the watch
-- ---------------------------------------------------------------------------

-- One training as the app loads it (rows.js TRAINING_COLUMNS), or null.
create function private.training_doc(t public.trainings)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case when t.id is null then null else jsonb_build_object(
    'id', t.id, 'client_id', t.client_id, 'revision', t.revision, 'archived', t.archived,
    'started_at', t.started_at, 'ended_at', t.ended_at, 'note', t.note, 'plan_id', t.plan_id,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'client_id', i.client_id, 'position', i.position, 'kind', i.kind,
        'exercise_id', i.exercise_id, 'break_seconds', i.break_seconds, 'break_started_at', i.break_started_at,
        'started_at', i.started_at, 'ended_at', i.ended_at, 'note', i.note,
        'sets', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', s.id, 'client_id', s.client_id, 'position', s.position, 'value', s.value,
            'weight_kg', s.weight_kg, 'continues', s.continues, 'is_break', s.is_break) order by s.position, s.id)
          from public.sets s where s.item_id = i.id), '[]'::jsonb)) order by i.position, i.id)
      from public.training_items i where i.training_id = t.id), '[]'::jsonb)) end;
$$;

create function public.watch_data()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'weight_step', (select p.weight_step from public.profiles p where p.id = (select auth.uid())),
    'exercises', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'measure', e.measure) order by e.id)
      from public.exercises e), '[]'::jsonb),
    'plans', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'abbr', p.abbr, 'color', p.color,
        'items', coalesce((
          select jsonb_agg(jsonb_build_object(
            'exercise_id', i.exercise_id, 'sets', i.sets, 'sets_max', i.sets_max,
            'value_min', i.value_min, 'value_max', i.value_max, 'weight_kg', i.weight_kg) order by i.position)
          from public.plan_items i where i.plan_id = p.id), '[]'::jsonb)) order by lower(p.name), p.id)
      from public.plans p), '[]'::jsonb));
$$;

-- The training with this client id, or (null) the one in progress.
create function public.watch_training(training uuid default null)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object('training', (
    select private.training_doc(t) from public.trainings t
    where case when training is null then t.ended_at is null and not t.archived else t.client_id = training end
    order by t.started_at desc limit 1));
$$;

-- Asked every few seconds: the training in progress and the watch's own training, revisions only.
create function public.watch_poll(training uuid default null)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'running', (select jsonb_build_object('client_id', t.client_id, 'revision', t.revision)
                from public.trainings t where t.ended_at is null and not t.archived
                order by t.started_at desc limit 1),
    'training', (select jsonb_build_object('client_id', t.client_id, 'revision', t.revision,
                   'ended', t.ended_at is not null, 'archived', t.archived)
                 from public.trainings t where t.client_id = training));
$$;

revoke execute on function private.training_doc(public.trainings) from public, anon;
grant  execute on function private.training_doc(public.trainings) to authenticated;
revoke execute on function public.watch_data(), public.watch_training(uuid), public.watch_poll(uuid) from public, anon;
grant  execute on function public.watch_data(), public.watch_training(uuid), public.watch_poll(uuid) to authenticated;

commit;
