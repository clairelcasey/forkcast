-- Time zone from the phone. profiles.timezone decides which day a meal, run
-- or skin entry belongs to; it used to stay on the default until changed by
-- hand. With timezone_auto on (the default), the app sets it to the phone's
-- time zone when they differ. Choosing one on /account or through the
-- connector's set_time_zone turns it off. Covered by the existing profiles
-- RLS policies (owner can select and update their own row).

alter table public.profiles
  add column timezone_auto boolean not null default true;
