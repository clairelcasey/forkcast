-- Skin log: pimples, breakouts and free-form notes, to look for patterns
-- with food. One row per entry; a day can have several. Notes are private to
-- the user under RLS. Days without an entry count as clear in the patterns
-- view (src/lib/skin/patterns.ts).

create table public.skin_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  local_date date not null,
  logged_at timestamptz not null default now(),
  kind text not null check (kind in ('pimple', 'breakout', 'note')),
  count smallint check (count between 1 and 50),
  areas text[] not null default '{}' check (
    areas <@ array['forehead', 'nose', 'cheeks', 'chin', 'jaw', 'neck', 'chest', 'back', 'other']::text[]
  ),
  note text check (char_length(note) between 1 and 500),
  via text not null default 'app' check (via in ('app', 'connector')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A note entry needs its note.
  check (kind <> 'note' or note is not null)
);

create index skin_logs_user_date_idx on public.skin_logs (user_id, local_date desc);

create trigger set_updated_at before update on public.skin_logs
  for each row execute function public.set_updated_at();

alter table public.skin_logs enable row level security;

create policy "Owner can select" on public.skin_logs for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Owner can insert" on public.skin_logs for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Owner can update" on public.skin_logs for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "Owner can delete" on public.skin_logs for delete to authenticated
  using ((select auth.uid()) = user_id);
