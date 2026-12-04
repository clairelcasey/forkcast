-- More nutrition facts (issue #46): carbs, fat, saturated fat, fiber, sugars,
-- added sugars and sodium for each meal, kept for trends. Computed in code
-- from the items' database entries or printed labels (never estimated):
--   {"totals": {"fiber_g": 12.3, "sodium_mg": 840}, "partial": ["sodium_mg"]}
-- A missing key is unknown, not zero; "partial" lists keys where some item
-- had no number. Null for meals logged before this column existed.
-- Covered by the existing meal_logs RLS policies (owner only).

alter table public.meal_logs
  add column nutrients jsonb
    check (
      nutrients is null
      or (
        jsonb_typeof(nutrients -> 'totals') = 'object'
        and jsonb_typeof(nutrients -> 'partial') = 'array'
      )
    );
