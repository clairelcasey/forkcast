-- Recipe units (issue #74): how recipe amounts are shown. "metric" shows
-- grams first (from the line's USDA household measures) with the original in
-- parentheses; "original" shows the recipe's own units first.
--
-- Separate from `units`, which is for weigh-ins and run distances: kitchen
-- scale grams and body weight in pounds go together fine.
--
-- RLS: profiles already allows the owner to read and update their own row.

alter table public.profiles
  add column recipe_units text not null default 'metric'
    check (recipe_units in ('metric', 'original'));
