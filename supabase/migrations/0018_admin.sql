-- "Editor" becomes "admin", and admins get app-wide usage numbers.
begin;

-- 1. Rename. Policies refer to the column and the function by id, so they keep working.
alter table public.profiles rename column is_editor to is_admin;
alter function private.is_editor() rename to is_admin;
create or replace function private.is_admin()
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce((select p.is_admin from public.profiles p where p.id = (select auth.uid())), false);
$$;

-- 2. Usage for the Admin page: totals only, never per user.
create function public.admin_usage()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Only admins can see usage' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'database_bytes', pg_database_size(current_database()),
    'storage_bytes',  (select coalesce(sum((o.metadata->>'size')::bigint), 0) from storage.objects o),
    'users',          (select count(*) from auth.users),
    'active_users_30d', (select count(distinct t.user_id) from public.trainings t
                         where t.started_at > now() - interval '30 days'),
    'trainings_30d',  (select count(*) from public.trainings t where t.started_at > now() - interval '30 days'),
    'ai_calls_today', (select count(*) from private.ai_calls a
                       where a.kind = 'call' and a.at > now() - interval '1 day')
  );
end;
$$;
revoke execute on function public.admin_usage() from public, anon;
grant execute on function public.admin_usage() to authenticated;

commit;
