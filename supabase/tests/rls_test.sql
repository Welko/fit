-- RLS / privilege tests for Reps.
--
-- Works in two places:
--  * Supabase SQL editor: paste the whole file and Run. It creates two fake
--    users, tests everything as them, and ROLLS BACK at the end, so nothing is
--    left behind. The last result row should say "ALL RLS TESTS PASSED".
--    Any failure stops the script with an error saying what went wrong.
--  * Locally: psql -v ON_ERROR_STOP=1 -f local_stub.sql -f ../migrations/0001_init.sql -f ../migrations/0002_break_started_at.sql … -f rls_test.sql
--
-- A = editor, B = normal user.

begin;

create function pg_temp.fails(q text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then return; end;
  raise exception 'EXPECTED FAILURE but it succeeded: %', q;
end $$;

create function pg_temp.eq(q text, expected bigint) returns void language plpgsql as $$
declare got bigint;
begin
  execute q into got;
  if got is distinct from expected then
    raise exception 'EXPECTED % but got % for: %', expected, got, q;
  end if;
end $$;

create function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', uid, true);
  execute 'set local role authenticated';
end $$;

-- The same user through an AI app (OAuth token: has a client_id claim).
create function pg_temp.as_ai_app(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'client_id', 'rls-test-client')::text, true);
  perform set_config('request.jwt.claim.sub', uid, true);
  execute 'set local role authenticated';
end $$;

create function pg_temp.as_admin() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

-- Setup as admin: two users; the trigger must create their profiles.
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', 'rls-test-editor@example.invalid'),
  ('bbbbbbbb-0000-0000-0000-00000000000b', 'rls-test-user@example.invalid');
select pg_temp.eq($q$select count(*) from public.profiles
  where id in ('aaaaaaaa-0000-0000-0000-00000000000a', 'bbbbbbbb-0000-0000-0000-00000000000b')$q$, 2);
update public.profiles set is_admin = true where id = 'aaaaaaaa-0000-0000-0000-00000000000a';

-- anon (not logged in) can read nothing, but can call ping()
set local role anon;
select pg_temp.fails('select * from public.categories');
select pg_temp.fails('select * from public.exercises');
select pg_temp.fails('select * from public.trainings');
select pg_temp.fails('select public.my_exercise_ids()');
select pg_temp.fails('select public.admin_usage()');
select pg_temp.eq('select count(*) from (select public.ping()) x', 1);
select pg_temp.as_admin();

-- B (not an editor)
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
select pg_temp.eq('select count(*) from public.profiles', 1);          -- only own profile
select pg_temp.eq('select count(*) from public.categories', 6);
select pg_temp.eq('select private.is_admin()::int', 0);
select pg_temp.fails('select public.is_admin()');                     -- helpers are not in the API (0016)
select pg_temp.fails('update public.profiles set is_admin = true');
select pg_temp.fails('select public.admin_usage()');                   -- usage is for admins only (0018)
select pg_temp.fails($q$update public.categories set color = '#000000'$q$);
select pg_temp.fails('delete from public.categories');
select pg_temp.fails($q$insert into public.exercises (name, category_id, created_by) values ('RLS test nope', 1, 'aaaaaaaa-0000-0000-0000-00000000000a')$q$);  -- not as someone else
select pg_temp.fails($q$insert into storage.objects (bucket_id, name) values ('exercise-images', 'rls-test-b.jpg')$q$);
select pg_temp.as_admin();

-- A (editor)
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-00000000000a');
select pg_temp.eq('select private.is_admin()::int', 1);
select pg_temp.eq($q$select count(*) from (select public.admin_usage() u) x
  where (u->>'users')::int >= 2 and (u->>'database_bytes')::bigint > 0 and u ? 'storage_bytes'
    and u ? 'active_users_30d' and u ? 'trainings_30d' and u ? 'ai_calls_today'$q$, 1);
insert into public.exercises (name, category_id, measure)
  select 'RLS test push-up', min(id), 'reps' from public.categories union all
  select 'RLS test plank',   min(id), 'time' from public.categories;
select pg_temp.eq($q$select count(*) from public.exercises
  where name like 'RLS test %' and id in (select public.my_exercise_ids())$q$, 2);
select pg_temp.fails($q$insert into public.exercises (name, category_id, created_by)
  select 'RLS test spoof', min(id), 'bbbbbbbb-0000-0000-0000-00000000000b' from public.categories$q$);
select pg_temp.fails($q$insert into public.exercises (name, category_id, measure)
  select 'RLS test bad', min(id), 'kg' from public.categories$q$);
update public.exercises set name = 'RLS test push-ups' where name = 'RLS test push-up';
select pg_temp.fails($q$update public.exercises set archived = true where name like 'RLS test %'$q$);
select pg_temp.fails($q$delete from public.exercises where name like 'RLS test %'$q$);
insert into storage.objects (bucket_id, name) values ('exercise-images', 'rls-test-a.jpg');
select pg_temp.fails($q$insert into storage.objects (bucket_id, name) values ('some-other-bucket', 'rls-test-a.jpg')$q$);
insert into public.trainings default values;                           -- A's own training
select pg_temp.as_admin();

-- B: trainings, items, sets, favourites
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
select pg_temp.eq($q$select count(*) from public.exercises where name like 'RLS test %'$q$, 2);
select pg_temp.fails('select created_by from public.exercises');      -- who added an exercise is private (0016)
select pg_temp.fails('select * from public.exercises');
select pg_temp.fails($q$select count(*) from public.exercises where created_by = 'aaaaaaaa-0000-0000-0000-00000000000a'$q$);
select pg_temp.eq($q$select count(*) from public.exercises where id in (select public.my_exercise_ids())$q$, 0);
update public.exercises set name = 'RLS test hacked';                  -- RLS: silently 0 rows
select pg_temp.eq($q$select count(*) from public.exercises where name = 'RLS test hacked'$q$, 0);
select pg_temp.eq($q$select count(*) from storage.objects where name = 'rls-test-a.jpg'$q$, 1);
select pg_temp.eq('select count(*) from public.trainings', 0);         -- cannot see A's training
insert into public.trainings default values;
select set_config('rls_test.b_training', (select id::text from public.trainings), true);
select pg_temp.fails('insert into public.trainings default values');  -- only one in progress
select pg_temp.fails($q$insert into public.trainings (user_id) values ('aaaaaaaa-0000-0000-0000-00000000000a')$q$);
insert into public.training_items (training_id, position, kind, exercise_id)
  select t.id, 1, 'exercise', e.id from public.trainings t, public.exercises e where e.name = 'RLS test push-ups';
insert into public.training_items (training_id, position, kind, break_seconds)
  select id, 2, 'break', 90 from public.trainings;
select pg_temp.fails($q$insert into public.training_items (training_id, position, kind)
  select id, 3, 'break' from public.trainings$q$);                     -- break without duration
insert into public.training_items (training_id, position, kind, break_started_at)
  select id, 3, 'break', now() from public.trainings;                  -- running break
update public.training_items set break_seconds = 60, break_started_at = null where position = 3;
select pg_temp.fails($q$insert into public.training_items (training_id, position, kind, exercise_id, break_started_at)
  select t.id, 4, 'exercise', e.id, now() from public.trainings t, public.exercises e
  where e.name = 'RLS test push-ups'$q$);                              -- exercise with a break time
update public.training_items set started_at = now(), ended_at = now() + interval '5 minutes'
  where kind = 'exercise';                                             -- exercise times
select pg_temp.fails($q$update public.training_items set ended_at = started_at - interval '1 minute'
  where kind = 'exercise'$q$);                                         -- end before start
select pg_temp.fails($q$update public.training_items set started_at = now()
  where kind = 'break'$q$);                                            -- breaks have no exercise times
insert into public.sets (item_id, position, value, weight_kg)
  select id, 1, 12, 20.5 from public.training_items where kind = 'exercise';
insert into public.favourites (exercise_id) select id from public.exercises where name = 'RLS test plank';
update public.trainings set ended_at = now() + interval '1 hour', archived = true;
select pg_temp.fails($q$update public.trainings set user_id = 'aaaaaaaa-0000-0000-0000-00000000000a'$q$);
select pg_temp.fails('delete from public.trainings');
delete from public.sets;                                               -- editing own training is allowed
select pg_temp.eq('select count(*) from public.sets', 0);
insert into public.sets (item_id, position, value)
  select id, 1, 10 from public.training_items where kind = 'exercise';
select pg_temp.as_admin();

-- A cannot see or touch B's data
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-00000000000a');
select pg_temp.eq('select count(*) from public.trainings', 1);         -- only A's own
select pg_temp.eq('select count(*) from public.training_items', 0);
select pg_temp.eq('select count(*) from public.sets', 0);
select pg_temp.eq('select count(*) from public.favourites', 0);
select pg_temp.eq('select count(*) from public.profiles', 1);
select pg_temp.fails($q$insert into public.training_items (training_id, position, kind, break_seconds)
  values (current_setting('rls_test.b_training')::bigint, 9, 'break', 10)$q$);
update public.trainings set archived = true where id = current_setting('rls_test.b_training')::bigint;
update public.sets set value = 999;
delete from public.training_items;
select pg_temp.as_admin();

-- Verify as admin that B's data was untouched by A
select pg_temp.eq($q$select count(*) from public.sets s join public.training_items i on i.id = s.item_id
  where i.training_id = current_setting('rls_test.b_training')::bigint and s.value = 999$q$, 0);
select pg_temp.eq($q$select count(*) from public.training_items
  where training_id = current_setting('rls_test.b_training')::bigint$q$, 3);
select pg_temp.eq($q$select count(*) from public.favourites
  where user_id = 'bbbbbbbb-0000-0000-0000-00000000000b'$q$, 1);

-- Plans (0005): private per user; a training can only follow its owner's plan.
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
insert into public.plans (name, abbr) values ('RLS test plan', 'RT');
select set_config('rls_test.b_plan', (select id::text from public.plans), true);
insert into public.plan_items (plan_id, position, exercise_id, sets, value_min, value_max)
  select current_setting('rls_test.b_plan')::bigint, 1, id, 3, 8, 12 from public.exercises where name = 'RLS test plank';
select pg_temp.fails($q$insert into public.plan_items (plan_id, position, exercise_id, value_min, value_max)
  select current_setting('rls_test.b_plan')::bigint, 2, id, 12, 8 from public.exercises where name = 'RLS test plank'$q$);
select pg_temp.fails($q$insert into public.plans (name, abbr) values ('RLS test long', repeat('A', 17))$q$);
update public.plan_items set sets = 3, sets_max = 4;                       -- a range of sets (0011)
select pg_temp.fails('update public.plan_items set sets = 4, sets_max = 3');
select pg_temp.fails($q$insert into public.plans (name, abbr, user_id)
  values ('RLS test spoof', 'RS', 'aaaaaaaa-0000-0000-0000-00000000000a')$q$);
update public.trainings set plan_id = current_setting('rls_test.b_plan')::bigint;
select pg_temp.as_admin();

select pg_temp.as_user('aaaaaaaa-0000-0000-0000-00000000000a');
select pg_temp.eq('select count(*) from public.plans', 0);
select pg_temp.eq('select count(*) from public.plan_items', 0);
select pg_temp.fails($q$insert into public.plan_items (plan_id, position, exercise_id)
  select current_setting('rls_test.b_plan')::bigint, 9, id from public.exercises limit 1$q$);
select pg_temp.fails($q$update public.trainings set plan_id = current_setting('rls_test.b_plan')::bigint$q$);
update public.plans set name = 'hacked';
delete from public.plans;
insert into public.plans (name, abbr) values ('RLS test A plan', 'RA');
update public.trainings set plan_id = (select id from public.plans);
select pg_temp.as_admin();

select pg_temp.eq($q$select count(*) from public.plans where name = 'RLS test plan'$q$, 1);
select pg_temp.eq($q$select count(*) from public.trainings where plan_id = current_setting('rls_test.b_plan')::bigint$q$, 1);
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
delete from public.plans;                                              -- own plan: allowed
select pg_temp.as_admin();
select pg_temp.eq('select count(*) from public.plan_items', 0);       -- items cascade
select pg_temp.eq('select count(*) from public.trainings where plan_id is not null', 1);  -- only A's

-- Weekly goals (0008): private per user.
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
insert into public.weekly_goals (category_id, sets) select id, 12 from public.categories where name = 'Chest';
insert into public.weekly_goals (category_id, sets) select id, 8 from public.categories where name = 'Back'
  on conflict (user_id, category_id) do update set sets = excluded.sets;             -- upsert, as the app does
insert into public.weekly_goals (category_id, sets) select id, 10 from public.categories where name = 'Back'
  on conflict (user_id, category_id) do update set sets = excluded.sets;
select pg_temp.eq($q$select sets from public.weekly_goals g join public.categories c on c.id = g.category_id
  where c.name = 'Back'$q$, 10);
select pg_temp.fails($q$insert into public.weekly_goals (category_id, sets)
  select id, 0 from public.categories where name = 'Legs'$q$);                        -- at least 1 set
select pg_temp.fails($q$insert into public.weekly_goals (user_id, category_id, sets)
  select 'aaaaaaaa-0000-0000-0000-00000000000a', id, 5 from public.categories where name = 'Legs'$q$);
select pg_temp.as_admin();

select pg_temp.as_user('aaaaaaaa-0000-0000-0000-00000000000a');
select pg_temp.eq('select count(*) from public.weekly_goals', 0);     -- cannot see B's
update public.weekly_goals set sets = 99;
delete from public.weekly_goals;
select pg_temp.as_admin();
select pg_temp.eq($q$select count(*) from public.weekly_goals
  where user_id = 'bbbbbbbb-0000-0000-0000-00000000000b' and sets <> 99$q$, 2);

-- Offline trainings (0010): save_training() stores a whole training, idempotently, only as its owner.
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
update public.trainings set archived = false, ended_at = null;       -- make room: B's earlier training stays
update public.trainings set ended_at = now();
select set_config('rls_test.doc', json_build_object(
  'client_id', '11111111-2222-3333-4444-555555555555', 'started_at', now() - interval '1 hour', 'note', 'offline',
  'plan_id', 999999,
  'items', json_build_array(
    json_build_object('kind', 'exercise', 'exercise_id', (select id from public.exercises where name = 'RLS test push-ups'),
      'started_at', now() - interval '50 minutes', 'ended_at', now() - interval '40 minutes',
      'sets', json_build_array(json_build_object('value', 10, 'weight_kg', 20), json_build_object('value', 5, 'continues', true, 'rest_seconds', 90))),
    json_build_object('kind', 'break', 'break_seconds', 60, 'break_started_at', now() - interval '39 minutes')))::text, true);
select public.save_training(current_setting('rls_test.doc')::jsonb);
select public.save_training(current_setting('rls_test.doc')::jsonb);   -- again: replaces, no duplicates
select pg_temp.eq($q$select count(*) from public.trainings where client_id = '11111111-2222-3333-4444-555555555555'$q$, 1);
select pg_temp.eq($q$select count(*) from public.trainings where client_id = '11111111-2222-3333-4444-555555555555' and plan_id is null$q$, 1);
select pg_temp.eq($q$select count(*) from public.training_items i join public.trainings t on t.id = i.training_id
  where t.client_id = '11111111-2222-3333-4444-555555555555'$q$, 2);
select pg_temp.eq($q$select count(*) from public.sets s join public.training_items i on i.id = s.item_id
  join public.trainings t on t.id = i.training_id where t.client_id = '11111111-2222-3333-4444-555555555555'$q$, 3);   -- 2 sets + the rest as a break row
-- A rest sent the old way (0012) becomes a break row before its set (0014); an ended break keeps its start
select pg_temp.eq($q$select count(*) from public.sets s join public.training_items i on i.id = s.item_id
  join public.trainings t on t.id = i.training_id where t.client_id = '11111111-2222-3333-4444-555555555555' and s.is_break and s.value = 90 and s.position = 2$q$, 1);
select pg_temp.eq($q$select count(*) from public.training_items i join public.trainings t on t.id = i.training_id
  where t.client_id = '11111111-2222-3333-4444-555555555555' and i.break_seconds = 60 and i.break_started_at is not null$q$, 1);
select pg_temp.as_admin();

-- The new way: a break row with a kept weight
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
select public.save_training(jsonb_set(current_setting('rls_test.doc')::jsonb, '{items,0,sets}',
  '[{"value": 10}, {"value": 75, "weight_kg": 20, "is_break": true}, {"value": 8}]'::jsonb));
select pg_temp.eq($q$select count(*) from public.sets s join public.training_items i on i.id = s.item_id
  join public.trainings t on t.id = i.training_id where t.client_id = '11111111-2222-3333-4444-555555555555'
  and s.is_break and s.value = 75 and s.weight_kg = 20 and s.position = 2$q$, 1);
select pg_temp.as_admin();

select pg_temp.as_user('aaaaaaaa-0000-0000-0000-00000000000a');
select pg_temp.fails($q$select public.save_training(current_setting('rls_test.doc')::jsonb)$q$);   -- B's training: A cannot overwrite it
select pg_temp.as_admin();
select pg_temp.eq($q$select count(*) from public.trainings where client_id = '11111111-2222-3333-4444-555555555555'
  and user_id = 'bbbbbbbb-0000-0000-0000-00000000000b' and note = 'offline'$q$, 1);

-- Anyone adds exercises (0013): not existing ones; the creator may edit theirs and add its photo.
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
insert into public.exercises (name, category_id) select 'RLS test own', min(id) from public.categories;
select pg_temp.eq($q$select count(*) from public.exercises where name = 'RLS test own' and id in (select public.my_exercise_ids())$q$, 1);
select pg_temp.fails($q$insert into public.exercises (name, category_id) select ' rls TEST push-UPS ', min(id) from public.categories$q$);  -- exists
update public.exercises set name = 'RLS test own renamed' where name = 'RLS test own';
select pg_temp.eq($q$select count(*) from public.exercises where name = 'RLS test own renamed'$q$, 1);
update public.exercises set name = 'RLS test hacked' where name = 'RLS test push-ups';   -- A's: silently 0 rows
select pg_temp.eq($q$select count(*) from public.exercises where name = 'RLS test push-ups'$q$, 1);
select pg_temp.fails($q$update public.exercises set archived = true where name = 'RLS test own renamed'$q$);
insert into storage.objects (bucket_id, name) select 'exercise-images', id || '/1.jpg' from public.exercises where name = 'RLS test own renamed';
select pg_temp.fails($q$insert into storage.objects (bucket_id, name) select 'exercise-images', id || '/1.jpg' from public.exercises where name = 'RLS test push-ups'$q$);
select pg_temp.fails($q$insert into storage.objects (bucket_id, name) values ('exercise-images', 'rls-test-b.jpg')$q$);
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-00000000000a');
select pg_temp.fails($q$insert into public.exercises (name, category_id) select 'RLS test own renamed', min(id) from public.categories$q$);  -- editors neither
update public.exercises set name = 'RLS test own by A' where name = 'RLS test own renamed';     -- editors edit all
select pg_temp.eq($q$select count(*) from public.exercises where name = 'RLS test own by A'$q$, 1);
select pg_temp.as_admin();

-- AI apps (0017): no exercise changes or photos; calls and writes are limited.
select pg_temp.as_ai_app('bbbbbbbb-0000-0000-0000-00000000000b');
select pg_temp.fails($q$insert into public.exercises (name, category_id) select 'RLS test by AI', min(id) from public.categories$q$);
update public.exercises set name = 'RLS test AI renamed' where name = 'RLS test own by A';    -- silently 0 rows
select pg_temp.eq($q$select count(*) from public.exercises where name = 'RLS test AI renamed'$q$, 0);
select pg_temp.fails($q$insert into storage.objects (bucket_id, name) select 'exercise-images', id || '/2.jpg' from public.exercises where name = 'RLS test own by A'$q$);
select pg_temp.fails('select count(*) from private.ai_calls');      -- the counts are not readable
select pg_temp.eq('select count(*) from public.trainings', 2);       -- reading is fine
do $$ begin for i in 1..10 loop perform public.ai_call(); end loop; end $$;
select pg_temp.fails('select public.ai_call()');                       -- 11th call within a minute
select pg_temp.as_admin();
update private.ai_calls set at = now() - interval '5 minutes';
insert into private.ai_calls (user_id, kind, at)
  select 'bbbbbbbb-0000-0000-0000-00000000000b', 'call', now() - interval '10 minutes' from generate_series(1, 29);
select pg_temp.as_ai_app('bbbbbbbb-0000-0000-0000-00000000000b');
select public.ai_call();                                               -- 40th today
select pg_temp.fails('select public.ai_call()');                       -- 41st today
-- New trainings and plans: 5 a day; a save that replaces one counts as a change.
do $$ begin for i in 1..4 loop
  perform public.save_training(json_build_object('client_id', gen_random_uuid(), 'started_at', now() - interval '2 hours',
    'ended_at', now() - interval '1 hour', 'items', '[]'::json)::jsonb);
end loop; end $$;
insert into public.plans (name, abbr) values ('RLS test AI plan', 'AI');   -- 5th new
select pg_temp.fails($q$select public.save_training(json_build_object('client_id', gen_random_uuid(), 'started_at', now() - interval '2 hours',
  'ended_at', now() - interval '1 hour', 'items', '[]'::json)::jsonb)$q$);       -- 6th new today
select pg_temp.fails($q$insert into public.plans (name, abbr) values ('RLS test AI plan 2', 'A2')$q$);
select public.save_training(jsonb_set(current_setting('rls_test.doc')::jsonb, '{note}', '"edited by AI"'));  -- a change, allowed
select pg_temp.eq($q$select count(*) from public.trainings where note = 'edited by AI'$q$, 1);
select pg_temp.eq($q$select count(*) from public.trainings$q$, 6);
update public.plans set note = 'by AI' where name = 'RLS test AI plan';
update public.trainings set archived = true where note = 'edited by AI';
select pg_temp.as_admin();
update public.trainings set plan_id = (select id from public.plans where name = 'RLS test AI plan')
  where user_id = 'bbbbbbbb-0000-0000-0000-00000000000b';
select pg_temp.as_ai_app('bbbbbbbb-0000-0000-0000-00000000000b');
delete from public.plans where name = 'RLS test AI plan';            -- one change, however many trainings followed it
select pg_temp.as_admin();
select pg_temp.eq($q$select count(*) from private.ai_calls where kind = 'write'$q$, 4);
select pg_temp.eq($q$select count(*) from private.ai_calls where kind = 'new'$q$, 5);
insert into private.ai_calls (user_id, kind, at)
  select 'bbbbbbbb-0000-0000-0000-00000000000b', 'write', now() - interval '10 minutes' from generate_series(1, 16);
select pg_temp.as_ai_app('bbbbbbbb-0000-0000-0000-00000000000b');
select pg_temp.fails($q$update public.trainings set note = 'once more' where archived$q$);   -- 21st change today
select pg_temp.as_admin();

-- The same user in the app (no client_id) is not limited.
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
select public.save_training(json_build_object('client_id', gen_random_uuid(), 'started_at', now() - interval '2 hours',
  'ended_at', now() - interval '1 hour', 'items', '[]'::json)::jsonb);
insert into public.plans (name, abbr) values ('RLS test app plan', 'AP');
insert into public.exercises (name, category_id) select 'RLS test app exercise', min(id) from public.categories;
select pg_temp.as_admin();
set local role anon;
select pg_temp.fails('select public.ai_call()');
select pg_temp.as_admin();

-- Sync (0019): two devices log into one training at once; nothing is lost.
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
update public.trainings set ended_at = coalesce(ended_at, now());
select set_config('rls_test.ex', (select id from public.exercises where name = 'RLS test push-ups')::text, true);
create function pg_temp.sync(d text) returns jsonb language sql as $$ select public.sync_training(d::jsonb) $$;
create function pg_temp.sv(c text) returns bigint language sql as $$
  select value::bigint from public.sets where client_id = c::uuid $$;
-- The phone starts a training with an exercise and two sets.
select set_config('rls_test.b1', format($j${"v": 1, "batch_id": "%s", "source": "phone",
  "training": {"client_id": "22222222-0000-0000-0000-000000000001", "at": "%s", "set": {"started_at": "%s", "note": "sync"}},
  "items": [{"client_id": "22222222-0000-0000-0000-0000000000a1", "set": {"position": 1, "kind": "exercise", "exercise_id": %s}}],
  "sets": [{"client_id": "22222222-0000-0000-0000-0000000000b1", "item": "22222222-0000-0000-0000-0000000000a1", "set": {"position": 1, "value": 10, "weight_kg": 60}},
           {"client_id": "22222222-0000-0000-0000-0000000000b2", "item": "22222222-0000-0000-0000-0000000000a1", "set": {"position": 2, "value": 9, "weight_kg": 60}}]}$j$,
  gen_random_uuid(), now() - interval '1 hour', now() - interval '1 hour', current_setting('rls_test.ex')), true);
select pg_temp.eq($q$select (pg_temp.sync(current_setting('rls_test.b1'))->>'status' = 'saved')::int$q$, 1);
select pg_temp.eq($q$select (pg_temp.sync(current_setting('rls_test.b1'))->>'revision')::bigint$q$, 1);   -- sent again: not applied twice
select pg_temp.eq($q$select count(*) from public.sets s join public.training_items i on i.id = s.item_id
  where i.client_id = '22222222-0000-0000-0000-0000000000a1'$q$, 2);
-- The watch logs a set at the same time: both are kept.
select pg_temp.sync($j${"v": 1, "batch_id": "33333333-0000-0000-0000-000000000001", "source": "garmin",
  "training": {"client_id": "22222222-0000-0000-0000-000000000001"},
  "sets": [{"client_id": "22222222-0000-0000-0000-0000000000b3", "item": "22222222-0000-0000-0000-0000000000a1", "set": {"position": 3, "value": 8, "weight_kg": 60}}]}$j$);
select pg_temp.eq($q$select count(*) from public.sets s join public.training_items i on i.id = s.item_id
  where i.client_id = '22222222-0000-0000-0000-0000000000a1'$q$, 3);
select pg_temp.eq($q$select revision from public.trainings where client_id = '22222222-0000-0000-0000-000000000001'$q$, 2);
select pg_temp.eq($q$select count(*) from public.trainings where client_id = '22222222-0000-0000-0000-000000000001' and note = 'sync' and not archived$q$, 1);
-- An edit from the value it had: just changes. Same spelling differences (60 vs "60.00") are not changes.
select pg_temp.sync(format($j${"v": 1, "batch_id": "%s", "training": {"client_id": "22222222-0000-0000-0000-000000000001"},
  "sets": [{"client_id": "22222222-0000-0000-0000-0000000000b1", "item": "22222222-0000-0000-0000-0000000000a1", "at": "%s",
            "set": {"value": 11, "weight_kg": "60.00"}, "was": {"value": 10, "weight_kg": 60}}]}$j$, gen_random_uuid(), now() - interval '30 minutes'));
select pg_temp.eq($q$select pg_temp.sv('22222222-0000-0000-0000-0000000000b1')$q$, 11);
select pg_temp.eq($q$select count(*) from public.sync_issues$q$, 0);
-- Changed on both devices: the newer is saved, the other kept as an issue.
select pg_temp.sync(format($j${"v": 1, "batch_id": "%s", "training": {"client_id": "22222222-0000-0000-0000-000000000001"},
  "sets": [{"client_id": "22222222-0000-0000-0000-0000000000b1", "item": "22222222-0000-0000-0000-0000000000a1", "at": "%s",
            "set": {"value": 12}, "was": {"value": 10}}]}$j$, gen_random_uuid(), now() - interval '40 minutes'));   -- older
select pg_temp.eq($q$select pg_temp.sv('22222222-0000-0000-0000-0000000000b1')$q$, 11);
select pg_temp.eq($q$select count(*) from public.sync_issues where doc->>'kind' = 'conflict' and doc->'not_saved'->>'value' = '12'
  and reason = 'It was changed on two devices at the same time.'$q$, 1);
select pg_temp.sync(format($j${"v": 1, "batch_id": "%s", "training": {"client_id": "22222222-0000-0000-0000-000000000001"},
  "sets": [{"client_id": "22222222-0000-0000-0000-0000000000b1", "item": "22222222-0000-0000-0000-0000000000a1", "at": "%s",
            "set": {"value": 13}, "was": {"value": 10}}]}$j$, gen_random_uuid(), now() - interval '20 minutes'));   -- newer
select pg_temp.eq($q$select pg_temp.sv('22222222-0000-0000-0000-0000000000b1')$q$, 13);
select pg_temp.eq($q$select count(*) from public.sync_issues where doc->>'kind' = 'conflict' and doc->'not_saved'->>'value' = '11'$q$, 1);
-- Training fields: only those sent change.
select pg_temp.sync(format($j${"v": 1, "batch_id": "%s", "training": {"client_id": "22222222-0000-0000-0000-000000000001",
  "set": {"ended_at": "%s"}, "was": {"ended_at": null}}}$j$, gen_random_uuid(), now() - interval '5 minutes'));
select pg_temp.eq($q$select count(*) from public.trainings where client_id = '22222222-0000-0000-0000-000000000001' and note = 'sync' and ended_at is not null$q$, 1);
-- Counting towards the week before (0022): false until set, then saved like any field.
select pg_temp.eq($q$select count(*) from public.trainings where client_id = '22222222-0000-0000-0000-000000000001' and not counts_previous_week$q$, 1);
select pg_temp.eq(format($q$select (pg_temp.sync(%L)->>'status' = 'saved')::int$q$, format($j${"v": 1, "batch_id": "%s", "training": {"client_id": "22222222-0000-0000-0000-000000000001",
  "set": {"counts_previous_week": true}, "was": {"counts_previous_week": false}}}$j$, gen_random_uuid())), 1);
select pg_temp.eq($q$select count(*) from public.trainings where client_id = '22222222-0000-0000-0000-000000000001' and counts_previous_week$q$, 1);
-- A removed set stays removed; a later change for it becomes an issue.
select pg_temp.sync(format($j${"v": 1, "batch_id": "%s", "training": {"client_id": "22222222-0000-0000-0000-000000000001"},
  "deleted": [{"client_id": "22222222-0000-0000-0000-0000000000b2", "was": {"value": 9}}]}$j$, gen_random_uuid()));
select pg_temp.eq($q$select count(*) from public.sets where client_id = '22222222-0000-0000-0000-0000000000b2'$q$, 0);
select pg_temp.sync(format($j${"v": 1, "batch_id": "%s", "training": {"client_id": "22222222-0000-0000-0000-000000000001"},
  "sets": [{"client_id": "22222222-0000-0000-0000-0000000000b2", "item": "22222222-0000-0000-0000-0000000000a1", "set": {"value": 7}, "was": {"value": 9}}]}$j$, gen_random_uuid()));
select pg_temp.eq($q$select count(*) from public.sets where client_id = '22222222-0000-0000-0000-0000000000b2'$q$, 0);
select pg_temp.eq($q$select count(*) from public.sync_issues where doc->>'kind' = 'removed' and doc->'change'->'set'->>'value' = '7'$q$, 1);
-- Removed after being changed elsewhere: removed, the changed row kept as an issue.
select pg_temp.sync(format($j${"v": 1, "batch_id": "%s", "training": {"client_id": "22222222-0000-0000-0000-000000000001"},
  "deleted": [{"client_id": "22222222-0000-0000-0000-0000000000b1", "was": {"value": 10}}]}$j$, gen_random_uuid()));
select pg_temp.eq($q$select count(*) from public.sync_issues where doc->>'kind' = 'removed_changed' and doc->'row'->>'value' = '13'$q$, 1);
-- An exercise removed on the phone while the watch logged a set for it: the set is kept as an issue.
select pg_temp.sync(format($j${"v": 1, "batch_id": "%s", "training": {"client_id": "22222222-0000-0000-0000-000000000001"},
  "deleted": [{"client_id": "22222222-0000-0000-0000-0000000000a1"}]}$j$, gen_random_uuid()));
select pg_temp.eq($q$select count(*) from public.training_items where client_id = '22222222-0000-0000-0000-0000000000a1'$q$, 0);
select pg_temp.eq($q$select count(*) from public.sync_issues where doc->>'kind' = 'removed_with_sets' and jsonb_array_length(doc->'sets') = 1$q$, 1);
select pg_temp.sync(format($j${"v": 1, "batch_id": "%s", "training": {"client_id": "22222222-0000-0000-0000-000000000001"},
  "sets": [{"client_id": "%s", "item": "22222222-0000-0000-0000-0000000000a1", "set": {"position": 4, "value": 6}}]}$j$, gen_random_uuid(), gen_random_uuid()));
select pg_temp.eq($q$select count(*) from public.sync_issues where reason = 'The exercise was removed from the training on the other device.'$q$, 1);
-- New rows for a discarded training are kept as an issue.
update public.trainings set archived = true where client_id = '22222222-0000-0000-0000-000000000001';
select pg_temp.sync(format($j${"v": 1, "batch_id": "%s", "training": {"client_id": "22222222-0000-0000-0000-000000000001"},
  "items": [{"client_id": "%s", "set": {"position": 2, "kind": "break", "break_seconds": 60}}]}$j$, gen_random_uuid(), gen_random_uuid()));
select pg_temp.eq($q$select count(*) from public.sync_issues where reason = 'The training was discarded on the phone.' and started_at is not null$q$, 1);
-- A batch that cannot be applied at all is kept whole, once.
select pg_temp.eq($q$select (pg_temp.sync('{"v": 99, "batch_id": "33333333-0000-0000-0000-000000000099", "source": "garmin"}')->>'status' = 'parked')::int$q$, 1);
select pg_temp.sync('{"v": 99, "batch_id": "33333333-0000-0000-0000-000000000099", "source": "garmin"}');
select pg_temp.eq($q$select count(*) from public.sync_issues where source = 'garmin' and reason like 'This version%' and doc->>'v' = '99'$q$, 2);   -- version check comes first
select pg_temp.eq($q$select (pg_temp.sync('{"v": 1, "training": {"client_id": "nonsense", "set": {}}}')->>'status' = 'parked')::int$q$, 1);
select pg_temp.eq($q$select (pg_temp.sync('{"v": 1, "training": {"client_id": "22222222-0000-0000-0000-0000000000ff"}}')->>'status' = 'parked')::int$q$, 1);
-- A second training in progress is kept as an issue.
select pg_temp.sync(format($j${"v": 1, "training": {"client_id": "22222222-0000-0000-0000-000000000002", "set": {"started_at": "%s"}}}$j$, now()));
select pg_temp.eq($q$select (pg_temp.sync(format('{"v": 1, "training": {"client_id": "%s", "set": {"started_at": "%s"}}}', gen_random_uuid(), now()))->>'status' = 'parked')::int$q$, 1);
select pg_temp.eq($q$select count(*) from public.sync_issues where reason = 'Another training was already in progress.'$q$, 1);
update public.trainings set ended_at = now() where ended_at is null;
-- Issues: the owner may only mark them resolved; internal tables are not readable.
update public.sync_issues set resolved_at = now() where reason like 'This version%';
select pg_temp.eq($q$select count(*) from public.sync_issues where resolved_at is not null$q$, 2);
select pg_temp.fails($q$update public.sync_issues set reason = 'changed'$q$);
select pg_temp.fails($q$select count(*) from private.deleted_rows$q$);
select pg_temp.fails($q$select count(*) from private.applied_batches$q$);
-- Weight step: own profile, within limits.
update public.profiles set weight_step = 2.5 where id = 'bbbbbbbb-0000-0000-0000-00000000000b';
select pg_temp.eq($q$select (weight_step * 100)::bigint from public.profiles where id = 'bbbbbbbb-0000-0000-0000-00000000000b'$q$, 250);
select pg_temp.fails($q$update public.profiles set weight_step = 0 where id = 'bbbbbbbb-0000-0000-0000-00000000000b'$q$);
select pg_temp.as_admin();
select pg_temp.eq($q$select count(*) from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'trainings'$q$, 1);
-- A can neither write into B's training nor see or resolve B's issues.
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-00000000000a');
select pg_temp.eq($q$select (pg_temp.sync(format('{"v": 1, "training": {"client_id": "22222222-0000-0000-0000-000000000001", "at": "%s", "set": {"note": "from A", "archived": false}}}', now() + interval '1 day'))->>'status' = 'parked')::int$q$, 1);
select pg_temp.eq($q$select count(*) from public.sync_issues where user_id = 'bbbbbbbb-0000-0000-0000-00000000000b'$q$, 0);
update public.sync_issues set resolved_at = now() where user_id = 'bbbbbbbb-0000-0000-0000-00000000000b';
update public.profiles set weight_step = 5 where id = 'bbbbbbbb-0000-0000-0000-00000000000b';
select pg_temp.as_admin();
select pg_temp.eq($q$select count(*) from public.trainings where client_id = '22222222-0000-0000-0000-000000000001' and note = 'sync' and archived$q$, 1);
select pg_temp.eq($q$select count(*) from public.sync_issues where user_id = 'bbbbbbbb-0000-0000-0000-00000000000b' and resolved_at is not null$q$, 2);
select pg_temp.eq($q$select (weight_step * 100)::bigint from public.profiles where id = 'bbbbbbbb-0000-0000-0000-00000000000b'$q$, 250);
-- Plans saved whole by their client id (0020): saving twice is saving once; nobody else's.
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
select set_config('rls_test.plan_doc', json_build_object('client_id', '33333333-0000-0000-0000-000000000001',
  'name', 'RLS test saved plan', 'abbr', 'SP', 'note', ' ', 'items', json_build_array(
    json_build_object('exercise_id', (select min(id) from public.exercises), 'sets', 3, 'sets_max', 4, 'value_min', 8, 'value_max', 10, 'weight_kg', 22.5),
    json_build_object('exercise_id', (select min(id) from public.exercises), 'sets', 2, 'note', 'per arm')))::text, true);
select set_config('rls_test.plan_id', public.save_plan(current_setting('rls_test.plan_doc')::jsonb)::text, true);
select pg_temp.eq($q$select public.save_plan(current_setting('rls_test.plan_doc')::jsonb)$q$, current_setting('rls_test.plan_id')::bigint);
select pg_temp.eq($q$select count(*) from public.plans where client_id = '33333333-0000-0000-0000-000000000001' and note is null$q$, 1);
select pg_temp.eq($q$select count(*) from public.plan_items where plan_id = current_setting('rls_test.plan_id')::bigint$q$, 2);
select pg_temp.eq($q$select (weight_kg * 10)::bigint from public.plan_items where plan_id = current_setting('rls_test.plan_id')::bigint and position = 1$q$, 225);
select public.save_plan(jsonb_set(jsonb_set(current_setting('rls_test.plan_doc')::jsonb, '{items}', '[]'), '{name}', '"RLS test renamed"'));
select pg_temp.eq($q$select count(*) from public.plan_items where plan_id = current_setting('rls_test.plan_id')::bigint$q$, 0);
select pg_temp.eq($q$select count(*) from public.plans where id = current_setting('rls_test.plan_id')::bigint and name = 'RLS test renamed'$q$, 1);
select pg_temp.fails($q$select public.save_plan('{"name": "no client id", "abbr": "NO"}')$q$);
select pg_temp.fails($q$select public.save_plan(jsonb_set(current_setting('rls_test.plan_doc')::jsonb, '{abbr}', '""'))$q$);  -- checks apply
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-00000000000a');
select pg_temp.fails($q$select public.save_plan(current_setting('rls_test.plan_doc')::jsonb)$q$);   -- B's client id
select pg_temp.eq($q$select count(*) from public.plans where client_id = '33333333-0000-0000-0000-000000000001'$q$, 0);
delete from public.plans where client_id = '33333333-0000-0000-0000-000000000001';                -- not A's: nothing happens
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
select pg_temp.eq($q$select count(*) from public.plans where client_id = '33333333-0000-0000-0000-000000000001' and name = 'RLS test renamed'$q$, 1);
delete from public.plans where client_id = '33333333-0000-0000-0000-000000000001';
select pg_temp.eq($q$select count(*) from public.plans where client_id = '33333333-0000-0000-0000-000000000001'$q$, 0);
-- The watch (0021): connected with a code typed in Reps; reads only its user's data.
create function pg_temp.as_client(uid text, client text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'client_id', client)::text, true);
  perform set_config('request.jwt.claim.sub', uid, true);
  execute 'set local role authenticated';
end $$;
-- The Edge Function (service role) starts a pairing; the watch shows its code.
select pg_temp.as_admin();
select set_config('rls_test.pair', public.watch_pair_start('Forerunner 970')::text, true);
select pg_temp.eq($q$select (current_setting('rls_test.pair')::jsonb->>'code' ~ '^[0-9]{6}$')::int$q$, 1);
select pg_temp.eq($q$select (public.watch_pair_status((current_setting('rls_test.pair')::jsonb->>'id')::uuid)->>'status' = 'waiting')::int$q$, 1);
select pg_temp.eq($q$select (public.watch_pair_status(gen_random_uuid())->>'status' = 'expired')::int$q$, 1);
-- Only the Edge Function may start pairings or see them.
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
select pg_temp.fails($q$select public.watch_pair_start('x')$q$);
select pg_temp.fails($q$select public.watch_pair_status(gen_random_uuid())$q$);
select pg_temp.fails($q$select public.watch_pair_done(gen_random_uuid(), gen_random_uuid())$q$);
select pg_temp.fails($q$select count(*) from private.watch_pairings$q$);
-- A wrong code finds nothing; an AI app cannot answer at all.
select pg_temp.eq($q$select (public.watch_pair_answer('000000', true) is null and current_setting('rls_test.pair')::jsonb->>'code' <> '000000')::int$q$, 1);
select pg_temp.as_client('bbbbbbbb-0000-0000-0000-00000000000b', 'some-ai-app');
select pg_temp.fails($q$select public.watch_pair_answer(current_setting('rls_test.pair')::jsonb->>'code', true)$q$);
-- The right code, Allow: the watch is told whose login to get.
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
select pg_temp.eq($q$select (public.watch_pair_answer(' ' || (current_setting('rls_test.pair')::jsonb->>'code'), true) = 'Forerunner 970')::int$q$, 1);
select pg_temp.eq($q$select (public.watch_pair_answer(current_setting('rls_test.pair')::jsonb->>'code', true) is null)::int$q$, 1);   -- only once
select pg_temp.as_admin();
select pg_temp.eq($q$select (public.watch_pair_status((current_setting('rls_test.pair')::jsonb->>'id')::uuid)->>'user_id' = 'bbbbbbbb-0000-0000-0000-00000000000b')::int$q$, 1);
insert into auth.sessions (id, user_id) values ('55555555-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-00000000000b');
select public.watch_pair_done((current_setting('rls_test.pair')::jsonb->>'id')::uuid, '55555555-0000-0000-0000-000000000001');
select pg_temp.fails($q$select public.watch_pair_done((current_setting('rls_test.pair')::jsonb->>'id')::uuid, gen_random_uuid())$q$);  -- once
-- Deny: the watch is told so; an old code is not taken any more.
select set_config('rls_test.pair2', public.watch_pair_start('vívoactive 5')::text, true);
select set_config('rls_test.pair3', public.watch_pair_start('Forerunner 165')::text, true);
update private.watch_pairings set created_at = now() - interval '11 minutes' where id = (current_setting('rls_test.pair3')::jsonb->>'id')::uuid;
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
select pg_temp.eq($q$select (public.watch_pair_answer(current_setting('rls_test.pair2')::jsonb->>'code', false) = 'vívoactive 5')::int$q$, 1);
select pg_temp.eq($q$select (public.watch_pair_answer(current_setting('rls_test.pair3')::jsonb->>'code', true) is null)::int$q$, 1);
select pg_temp.as_admin();
select pg_temp.eq($q$select (public.watch_pair_status((current_setting('rls_test.pair2')::jsonb->>'id')::uuid)->>'status' = 'denied')::int$q$, 1);
select pg_temp.eq($q$select (public.watch_pair_status((current_setting('rls_test.pair3')::jsonb->>'id')::uuid)->>'status' = 'expired')::int$q$, 1);
-- Guessing codes stops after 10 wrong ones.
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-00000000000a');
do $$ begin for n in 1..10 loop perform public.watch_pair_answer('99999' || (n % 10), true); end loop; end $$;
select pg_temp.fails($q$select public.watch_pair_answer('123456', true)$q$);
-- The connected watch: its owner sees it; someone else neither sees nor disconnects it.
select pg_temp.eq($q$select count(*) from public.watches$q$, 0);
select set_config('rls_test.watch_id', (select id from public.watches limit 1)::text, true);
select pg_temp.as_admin();
select set_config('rls_test.watch_id', (select id from public.watches where user_id = 'bbbbbbbb-0000-0000-0000-00000000000b')::text, true);
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-00000000000a');
select public.disconnect_watch(current_setting('rls_test.watch_id')::bigint);
select pg_temp.fails($q$insert into public.watches (name) values ('not through the API')$q$);
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
select pg_temp.eq($q$select count(*) from public.watches where name = 'Forerunner 970'$q$, 1);
-- What the watch reads, with its user's login: own data, the training as the app loads it.
insert into public.plans (name, abbr) values ('RLS test watch plan', 'WP');
select set_config('rls_test.wb', format($j${"v": 1, "batch_id": "%s", "source": "garmin",
  "training": {"client_id": "44444444-0000-0000-0000-000000000001", "at": "%s", "set": {"started_at": "%s", "plan_id": %s}},
  "items": [{"client_id": "44444444-0000-0000-0000-0000000000a1", "set": {"position": 1, "kind": "exercise", "exercise_id": %s, "started_at": "%s"}}],
  "sets": [{"client_id": "44444444-0000-0000-0000-0000000000b1", "item": "44444444-0000-0000-0000-0000000000a1", "set": {"position": 1, "value": 10, "weight_kg": 61.25}}]}$j$,
  gen_random_uuid(), now(), now() - interval '10 minutes', (select id from public.plans where name = 'RLS test watch plan'),
  current_setting('rls_test.ex'), now() - interval '9 minutes'), true);
select pg_temp.eq($q$select (pg_temp.sync(current_setting('rls_test.wb'))->>'status' = 'saved')::int$q$, 1);
select pg_temp.eq($q$select (public.watch_data()->>'weight_step')::numeric * 100$q$, 250);
select pg_temp.eq($q$select jsonb_array_length(public.watch_data()->'plans')$q$, (select count(*) from public.plans));
select pg_temp.eq($q$select count(*) from jsonb_array_elements(public.watch_data()->'plans') p where p->>'name' = 'RLS test watch plan' and p->>'abbr' = 'WP'$q$, 1);
select pg_temp.eq($q$select jsonb_array_length(public.watch_data()->'exercises')$q$, (select count(*) from public.exercises));
select pg_temp.eq($q$select (public.watch_training()->'training'->>'client_id' = '44444444-0000-0000-0000-000000000001')::int$q$, 1);
select pg_temp.eq($q$select ((public.watch_training()->'training'->'items'->0->'sets'->0->>'weight_kg')::numeric * 100)::bigint$q$, 6125);
select pg_temp.eq($q$select (public.watch_poll('44444444-0000-0000-0000-000000000001')->'running'->>'revision')::bigint$q$, 1);
select pg_temp.eq($q$select (public.watch_poll('44444444-0000-0000-0000-000000000001')->'training'->>'ended')::boolean::int$q$, 0);
select pg_temp.eq($q$select (public.watch_training('22222222-0000-0000-0000-000000000001')->'training'->>'archived')::boolean::int$q$, 1);
-- Disconnect: the watch's login ends.
select public.disconnect_watch(current_setting('rls_test.watch_id')::bigint);
select pg_temp.eq($q$select count(*) from public.watches$q$, 0);
select pg_temp.as_admin();
select pg_temp.eq($q$select count(*) from auth.sessions where id = '55555555-0000-0000-0000-000000000001'$q$, 0);
-- Someone else sees none of the watch's data.
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-00000000000a');
select pg_temp.eq($q$select (public.watch_training('44444444-0000-0000-0000-000000000001')->'training' = 'null'::jsonb)::int$q$, 1);
select pg_temp.eq($q$select (public.watch_poll('44444444-0000-0000-0000-000000000001')->'training' = 'null'::jsonb)::int$q$, 1);
select pg_temp.eq($q$select count(*) from jsonb_array_elements(public.watch_data()->'plans') p where p->>'name' = 'RLS test watch plan'$q$, 0);
select pg_temp.as_admin();
set local role anon;
select pg_temp.fails($q$select public.watch_data()$q$);
select pg_temp.fails($q$select public.watch_poll(null)$q$);
select pg_temp.fails($q$select public.watch_pair_answer('123456', true)$q$);
select pg_temp.fails($q$select public.watch_pair_start('x')$q$);
select pg_temp.as_admin();
set local role anon;
select pg_temp.fails($q$select public.sync_training('{"v": 1}')$q$);
select pg_temp.fails($q$select public.save_plan('{"client_id": "33333333-0000-0000-0000-000000000002", "name": "anon", "abbr": "AN"}')$q$);
select pg_temp.as_admin();

-- Sharing a plan with a code (0023).
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-00000000000a');
select set_config('rls_test.code', public.share_plan('{"reps_plan": 1, "name": "Shared", "abbr": "SH", "items": [{"exercise": "Push-ups", "sets": 3}]}'), true);
select pg_temp.eq($q$select (current_setting('rls_test.code') ~ '^[2-9A-HJ-NP-Z]{8}$')::int$q$, 1);
select pg_temp.fails($q$select public.share_plan('{"name": "not a plan"}')$q$);
select pg_temp.fails($q$select count(*) from public.plan_shares$q$);                        -- not readable directly
select pg_temp.fails($q$insert into public.plan_shares (code, plan) values ('AAAAAAAA', '{}')$q$);
select pg_temp.as_admin();
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
select pg_temp.fails($q$select count(*) from public.plan_shares$q$);
-- Another user copies it, typed in any case and with the dash.
select pg_temp.eq(format($q$select (public.import_plan_share(%L)->>'name' = 'Shared')::int$q$,
  lower(left(current_setting('rls_test.code'), 4) || '-' || right(current_setting('rls_test.code'), 4))), 1);
select pg_temp.eq($q$select (public.import_plan_share('22222222') is null)::int$q$, 1);     -- no such code
-- At most 10 tries a minute (2 so far, 8 more are allowed).
select pg_temp.eq($q$select count(*) from (select public.import_plan_share('22222222') from generate_series(1, 8)) x$q$, 8);
select pg_temp.fails($q$select public.import_plan_share('22222222')$q$);
select pg_temp.as_admin();
-- A code that ran out is not found.
update public.plan_shares set expires_at = now() - interval '1 minute' where code = current_setting('rls_test.code');
delete from private.plan_share_tries;
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
select pg_temp.eq(format($q$select (public.import_plan_share(%L) is null)::int$q$, current_setting('rls_test.code')), 1);
select pg_temp.as_admin();
set local role anon;
select pg_temp.fails($q$select public.import_plan_share('22222222')$q$);
select pg_temp.as_admin();

rollback;
-- Only reached if nothing above failed.
select 'ALL RLS TESTS PASSED' as result;
