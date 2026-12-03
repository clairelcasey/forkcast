-- Numbers copied from a nutrition label or a chain's published nutrition
-- page (the claude.ai connector's log_label_item, issue #55). Rule 5 still
-- holds: nothing estimated, only numbers printed by the maker.
alter table public.meal_logs drop constraint meal_logs_source_check;
alter table public.meal_logs
  add constraint meal_logs_source_check
  check (source in ('cache', 'ai', 'manual', 'label'));
