-- Estimated meals (rule 5's second exception). When the nutrition database
-- (USDA) isn't answering, a meal can be saved with Claude's estimate,
-- stored as source = 'estimate' and marked on every item (items[].estimate),
-- so estimates never pass for looked-up numbers. Numbers the user gives
-- themselves stay source = 'manual', as with manual entry in the app.
alter table public.meal_logs drop constraint meal_logs_source_check;
alter table public.meal_logs
  add constraint meal_logs_source_check
  check (source in ('cache', 'ai', 'manual', 'label', 'estimate'));
