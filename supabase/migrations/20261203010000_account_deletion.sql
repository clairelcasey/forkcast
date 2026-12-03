-- In-app account deletion (issue #18).
--
-- Deletes the caller's own auth user. Every table references auth.users with
-- on delete cascade, so all of the user's rows go with it (profiles, meals,
-- saved meals, foods, places, workouts, day targets, weigh-ins, AI calls,
-- eval cases, Strava connection). Runs as the owner (security definer) so
-- the app never needs the service-role key; it can only ever delete
-- auth.uid(). The app revokes Strava access first.
--
-- The email stays on allowed_users (the access list is not user data);
-- remove it there to stop the email signing up again.

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  -- The shared demo account can't be deleted from the app.
  if exists (
    select 1 from public.profiles p where p.user_id = uid and p.is_demo
  ) then
    raise exception 'the demo account cannot be deleted' using errcode = '42501';
  end if;
  delete from auth.users where id = uid;
end;
$$;

revoke execute on function public.delete_my_account() from anon, public;
grant execute on function public.delete_my_account() to authenticated;
