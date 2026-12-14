-- Reps: limits for AI apps connected through the MCP server (OAuth tokens,
-- which carry a client_id claim; the app's own logins do not).
--  * They cannot add or change exercises or upload exercise photos.
--  * Per user: 10 tool calls a minute and 40 a day (the MCP server calls
--    ai_call() before each tool); 5 new trainings or plans a day; 20 changes
--    (updates, archiving, deleting plans) a day. Writes are counted here in the
--    database whichever way they arrive.
--  Sized so 10 users at these limits stay within the Supabase Free Plan
--  (5 GB egress, 500k function calls a month; database growth ~50 MB a month).

begin;

create function private.from_ai_app()
returns boolean
language sql
stable
set search_path = ''
as $$ select coalesce((select auth.jwt()) ->> 'client_id', '') <> ''; $$;
revoke execute on function private.from_ai_app() from public, anon;
grant  execute on function private.from_ai_app() to authenticated;

create policy "exercises: not added by AI apps" on public.exercises
  as restrictive for insert to authenticated
  with check (not (select private.from_ai_app()));
create policy "exercises: not changed by AI apps" on public.exercises
  as restrictive for update to authenticated
  using (not (select private.from_ai_app()));
create policy "storage: no uploads by AI apps" on storage.objects
  as restrictive for insert to authenticated
  with check (not (select private.from_ai_app()));

-- Recent calls and writes, per user, for the last day. Not readable through the API.
create table private.ai_calls (
  user_id uuid not null references auth.users (id) on delete cascade,
  kind    text not null check (kind in ('call', 'new', 'write')),
  at      timestamptz not null default now()
);
create index ai_calls_user_at_idx on private.ai_calls (user_id, kind, at);

create function private.count_ai(p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  per_minute integer := case p_kind when 'call' then 10 when 'new' then 5 else 10 end;
  per_day    integer := case p_kind when 'call' then 40 when 'new' then 5 else 20 end;
  what       text    := case p_kind when 'call' then 'requests' when 'new' then 'new trainings or plans'
                          else 'changes to trainings or plans' end;
begin
  if uid is null then raise exception 'not logged in'; end if;
  delete from private.ai_calls where user_id = uid and at < now() - interval '1 day';
  if (select count(*) from private.ai_calls a
      where a.user_id = uid and a.kind = p_kind and a.at > now() - interval '1 minute') >= per_minute then
    raise exception 'AI app limit: at most % % a minute. Try again in a minute.', per_minute, what;
  end if;
  if (select count(*) from private.ai_calls a where a.user_id = uid and a.kind = p_kind) >= per_day then
    raise exception 'AI app limit: at most % % a day. Try again tomorrow, or use the Reps app.', per_day, what;
  end if;
  insert into private.ai_calls (user_id, kind) values (uid, p_kind);
end;
$$;
revoke execute on function private.count_ai(text) from public, anon, authenticated;

-- Called by the MCP server before each tool.
create function public.ai_call()
returns void
language sql
security definer
set search_path = ''
as $$ select private.count_ai('call'); $$;
revoke execute on function public.ai_call() from public, anon;
grant  execute on function public.ai_call() to authenticated;

-- AFTER triggers: save_training's insert ... on conflict counts as an insert
-- only when the training is new, otherwise as an update. Deleting a plan counts once, not once
-- more for every training that followed it.
create function private.count_ai_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.from_ai_app() then return null; end if;
  if tg_table_name = 'trainings' and tg_op = 'UPDATE' then
    -- a deleted plan clearing its trainings' plan: the deletion was counted
    if old.plan_id is not null and new.plan_id is null
       and not exists (select 1 from public.plans p where p.id = old.plan_id) then
      return null;
    end if;
  end if;
  perform private.count_ai(case tg_op when 'INSERT' then 'new' else 'write' end);
  return null;
end;
$$;
revoke execute on function private.count_ai_write() from public, anon, authenticated;

create trigger trainings_count_ai after insert or update on public.trainings
  for each row execute function private.count_ai_write();
create trigger plans_count_ai after insert or update or delete on public.plans
  for each row execute function private.count_ai_write();

commit;
