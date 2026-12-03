# Forkcast

A personal AI nutrition tracker: a Next.js web app installed on an iPhone home
screen. Type one line ("salmon bowl, half the rice, iced latte") and get a
logged meal; protein and calorie targets follow the day's training.

The full product spec is [`docs/spec.md`](docs/spec.md). Conventions for
contributors (and Claude Code) are in [`CLAUDE.md`](CLAUDE.md).

## Status

Milestone 1 (Foundation): Next.js PWA, Supabase email + password sign-in with an
allowlist, per-user tables with row-level security, CI with gitleaks, Sentry.

## Stack

Next.js (App Router, TypeScript) on Vercel · Tailwind + shadcn/ui · Supabase
(Auth, Postgres + pgvector, RLS) · Claude API (server-side only) · Sentry.

## Local development

Requires Node 22+ and pnpm (`corepack enable`).

```bash
pnpm install
cp .env.example .env.local   # fill in Supabase URL + publishable key
pnpm dev
```

Database migrations live in `supabase/migrations/`. With Docker running you can
use a local Supabase stack:

```bash
pnpm exec supabase start        # local Postgres + Auth
pnpm exec supabase db reset     # apply migrations
```

Add your email to the allowlist, then use "Create an account" on the login page:

```sql
insert into public.allowed_users (email) values ('you@example.com');
```

## Demo account

A shared login with two weeks of **made-up** meals, runs and weigh-ins, for
showing the app without real data. It has a lower AI cap (10 parses a day), no
Strava and no account deletion. Users can't change the demo flag themselves.

1. Allowlist the demo email as a demo account (SQL editor):

   ```sql
   insert into public.allowed_users (email, is_demo)
   values ('demo@example.com', true);
   ```

2. Set `DEMO_EMAIL` and `DEMO_PASSWORD` (server-only) in `.env.local`, and in
   Vercel for the deployed app.
3. Create and seed it: `pnpm seed:demo`. It signs in as the demo user (creating
   the account on the first run) and writes as that user under RLS. It
   refuses any account that isn't a demo account.

With both variables set, the login page shows **Try the demo**: one tap signs
in and reseeds, so every visit starts from fresh data ending today.

## Checks

```bash
pnpm typecheck && pnpm lint && pnpm test
```

CI also runs a production build and a gitleaks secret scan on every pull request.
