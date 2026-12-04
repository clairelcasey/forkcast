-- Fiber goal (issue #38): a daily target in grams, the same on every day
-- type. Fiber eaten is already stored per meal in meal_logs.nutrients
-- (issue #46), so meals need no new column. Covered by the existing profiles
-- RLS policies (owner can select and update their own row).

alter table public.profiles
  add column fiber_target_g integer not null default 28
    check (fiber_target_g between 5 and 100);
