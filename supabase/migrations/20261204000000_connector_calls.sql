-- connector_calls: every tool call made through the claude.ai connector
-- (/api/mcp). Chats in claude.ai aren't Forkcast's own Claude calls, so they
-- can't go in ai_calls (no model, tokens or cost on our side); this is the
-- rule 6 log for them. Written by the server acting as the user (the OAuth
-- token), never edited.

create table public.connector_calls (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  tool text not null check (char_length(tool) <= 64),
  -- The OAuth client that made the call (the claude.ai connector's client id).
  client_id text check (char_length(client_id) <= 200),
  ok boolean not null,
  -- A short error code, never the tool's input.
  error text check (char_length(error) <= 200),
  latency_ms integer check (latency_ms >= 0),
  created_at timestamptz not null default now()
);

create index connector_calls_user_time_idx
  on public.connector_calls (user_id, created_at desc);

alter table public.connector_calls enable row level security;
create policy "Owner can select" on public.connector_calls for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Owner can insert" on public.connector_calls for insert to authenticated
  with check ((select auth.uid()) = user_id);
