-- Edit tracking for confirm cards (issue #17).
--
-- When a card that came from the AI parser or a saved meal is saved, keep what
-- the card first showed next to what was saved. "Edit rate" is the share of
-- those cards changed before saving; heavily edited ones become candidate
-- eval cases (listed privately in /stats, never committed).
--
-- New columns on meal_logs inherit its owner-only RLS policies.

alter table public.meal_logs
  -- Where the card's first numbers came from; null for manual entry and
  -- one-tap "Log again" (no card).
  add column parsed_source text check (parsed_source in ('ai', 'cache')),
  -- The items as the card first showed them.
  add column parsed_items jsonb,
  add column parsed_calories numeric check (parsed_calories >= 0),
  add column parsed_protein_g numeric check (parsed_protein_g >= 0),
  -- Whether the saved items differ from the card as first shown.
  add column edited boolean,
  -- Time from submitting the line to the card appearing (client-measured).
  add column parse_ms integer check (parse_ms >= 0 and parse_ms <= 600000),
  add constraint meal_logs_parsed_complete check (
    (parsed_source is null
      and parsed_items is null
      and parsed_calories is null
      and parsed_protein_g is null
      and edited is null)
    or (parsed_source is not null
      and parsed_items is not null
      and parsed_calories is not null
      and parsed_protein_g is not null
      and edited is not null)
  );

-- The stats view reads recent logs and calls by time.
create index meal_logs_user_logged_at_idx
  on public.meal_logs (user_id, logged_at desc);
