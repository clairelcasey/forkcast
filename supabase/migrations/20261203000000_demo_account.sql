-- Demo account (issue #18).
--
-- A demo account is an allowlisted email marked is_demo. The flag is copied
-- to its profile at sign-up, and users can't change it themselves: the demo
-- login is shared, so whoever has it must not be able to lift the demo
-- limits (lower AI cap, no Strava, no account deletion).

alter table public.allowed_users
  add column is_demo boolean not null default false;

-- Profiles start with the allowlist's demo flag.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (user_id, is_demo)
  values (
    new.id,
    coalesce(
      (select a.is_demo from public.allowed_users a
        where a.email = lower(new.email)),
      false
    )
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;

revoke execute on function public.handle_new_user() from anon, authenticated, public;

-- Signed-in users can edit their profile, but not its demo flag. Changing it
-- takes the SQL editor (postgres role).
create or replace function public.protect_profile_demo_flag()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.is_demo is distinct from old.is_demo
     and current_user in ('authenticated', 'anon') then
    raise exception 'is_demo can only be changed by an admin'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.protect_profile_demo_flag() from anon, authenticated, public;

create trigger protect_demo_flag
  before update on public.profiles
  for each row execute function public.protect_profile_demo_flag();

-- ai_calls rows are never deleted by users, except a demo account's when its
-- fake data is reseeded.
create policy "Demo owner can delete" on public.ai_calls
  for delete to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.profiles p
      where p.user_id = (select auth.uid()) and p.is_demo
    )
  );
grant delete on public.ai_calls to authenticated;
