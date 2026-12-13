-- Reps: limits for AI apps connected through the MCP server (OAuth tokens,
-- which carry a client_id claim; the app's own logins do not).
--  * They cannot add or change exercises or upload exercise photos.
--  * At most 30 tool calls a minute and 500 a day per user (the MCP server
--    calls ai_call() before each tool), and at most 100 trainings or plans
--    saved a day, counted here in the database whichever way they arrive.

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

-- Recent calls and writes, per user. Not readable through the API.
create table private.ai_calls (
  user_id uuid not null references auth.users (id) on delete cascade,
  kind    text not null check (kind in ('call', 'write')),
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
  per_minute integer := case p_kind when 'call' then 30 else 100 end;
  per_day    integer := case p_kind when 'call' then 500 else 100 end;
begin
  if uid is null then raise exception 'not logged in'; end if;
  delete from private.ai_calls where user_id = uid and at < now() - interval '1 day';
  if (select count(*) from private.ai_calls a
      where a.user_id = uid and a.kind = p_kind and a.at > now() - interval '1 minute') >= per_minute then
    raise exception 'Too many requests from AI apps: at most % a minute. Try again in a minute.', per_minute;
  end if;
  if (select count(*) from private.ai_calls a where a.user_id = uid and a.kind = p_kind) >= per_day then
    raise exception 'AI apps reached today''s limit (% %s a day). Try again tomorrow.', per_day,
      case p_kind when 'call' then 'request' else 'saved training or plan' end;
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

create function private.count_ai_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.from_ai_app() then perform private.count_ai('write'); end if;
  return new;
end;
$$;
revoke execute on function private.count_ai_write() from public, anon, authenticated;

create trigger trainings_count_ai before insert on public.trainings
  for each row execute function private.count_ai_write();
create trigger plans_count_ai before insert on public.plans
  for each row execute function private.count_ai_write();

commit;
