-- Where a meal was logged from: the app, or a claude.ai chat through the
-- connector (/api/mcp, issue #55). `source` still says where the numbers came
-- from (ai = database entries picked by an AI, cache = a saved meal, manual).
alter table public.meal_logs
  add column via text not null default 'app' check (via in ('app', 'connector'));
