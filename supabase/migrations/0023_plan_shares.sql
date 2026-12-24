-- 0023: share a plan with a code.
-- Sharing a plan as a picture also makes a code (8 characters, e.g. K7QM-2XPA,
-- shown as two groups of four). Whoever has the code can copy the plan into
-- their own Reps (Plans → Import plan) for 7 days.
--
-- * plan_shares: a copy of the plan as it was when shared, in the app's plan
--   file format (reps_plan 1: names, exercises by name, sets, reps, weights;
--   no notes). Later changes to the plan do not change it. No one reads the
--   table directly (row level security without policies): only the two
--   functions below.
-- * share_plan(plan) → code. A code is random (from gen_random_uuid, so not
--   guessable from the ones before) and unique (the table's key; a taken one
--   is drawn again). At most 20 shares a day per user.
-- * import_plan_share(code) → the plan, or null when there is no such code or
--   it has run out. At most 10 tries a minute per user, so codes cannot be
--   guessed: 32^8 (about 10^12) codes, of which only a handful are in use.

create table public.plan_shares (
  code       text primary key check (code ~ '^[2-9A-HJ-NP-Z]{8}$'),   -- no 0/O, 1/I: easy to type
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  plan       jsonb not null check (length(plan::text) <= 20000),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);
create index plan_shares_user_idx on public.plan_shares (user_id, created_at);
alter table public.plan_shares enable row level security;   -- no policies: only through the functions
revoke all on public.plan_shares from anon, authenticated;

create table private.plan_share_tries (
  user_id uuid not null,
  at      timestamptz not null default now()
);
create index plan_share_tries_idx on private.plan_share_tries (user_id, at);

create function public.share_plan(p_plan jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid      constant uuid := auth.uid();
  alphabet constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';   -- 32 characters
  b        bytea;
  c        text;
  i        int;
begin
  if uid is null then raise exception 'Log in to share a plan.'; end if;
  if p_plan->>'reps_plan' is distinct from '1' or jsonb_typeof(p_plan->'items') is distinct from 'array' then
    raise exception 'This is not a Reps plan.';
  end if;
  delete from public.plan_shares where expires_at < now();
  if (select count(*) from public.plan_shares where user_id = uid and created_at > now() - interval '1 day') >= 20 then
    raise exception 'You shared 20 plans today. Try again tomorrow.';
  end if;
  loop
    -- 8 random bytes of a version 4 uuid (not the version and variant ones), each to one of 32 characters
    b := uuid_send(gen_random_uuid());
    c := '';
    foreach i in array array[0, 1, 2, 3, 4, 5, 9, 10] loop
      c := c || substr(alphabet, get_byte(b, i) % 32 + 1, 1);
    end loop;
    begin
      insert into public.plan_shares (code, user_id, plan) values (c, uid, p_plan);
      return c;
    exception when unique_violation then
      null;   -- taken: draw another
    end;
  end loop;
end;
$$;

create function public.import_plan_share(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid constant uuid := auth.uid();
  c   constant text := upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g'));   -- "k7qm-2xpa" works too
  p   jsonb;
begin
  if uid is null then raise exception 'Log in to import a plan.'; end if;
  delete from private.plan_share_tries where at < now() - interval '1 hour';
  if (select count(*) from private.plan_share_tries where user_id = uid and at > now() - interval '1 minute') >= 10 then
    raise exception 'Too many tries. Wait a minute.';
  end if;
  insert into private.plan_share_tries (user_id) values (uid);
  select s.plan into p from public.plan_shares s where s.code = c and s.expires_at > now();
  return p;   -- null: no such code, or it ran out (the try still counts)
end;
$$;

revoke execute on function public.share_plan(jsonb), public.import_plan_share(text) from public, anon;
grant  execute on function public.share_plan(jsonb), public.import_plan_share(text) to authenticated;
