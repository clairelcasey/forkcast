# Forkcast

A personal AI nutrition tracker: a Next.js web app installed on an iPhone home
screen. Type one line ("salmon bowl, half the rice, iced latte") and get a
logged meal; protein and calorie targets follow the day's training.

The full product spec is [`docs/spec.md`](docs/spec.md). Conventions for
contributors (and Claude Code) are in [`CLAUDE.md`](CLAUDE.md).

## What it does

- **Log a meal in one line.** Claude splits the line into foods, the app
  searches USDA FoodData Central, Claude picks the matching entry and a
  portion, and code does the math. A confirm card shows the result before
  anything is saved.
- **Saved meals** ("usual bowl, no rice") are matched in plain code before any
  AI call, so repeat meals are instant and free.
- **Targets follow training.** Runs (from Strava, or typed in as miles) set the
  day type, and the day type sets the protein and calorie targets.
- **Weight trend**, not daily swings, feeds a maintenance estimate.
- Works offline: meals logged without signal sync when the phone is back
  online.

## Architecture

```mermaid
flowchart LR
  subgraph Phone["iPhone (PWA)"]
    UI["Next.js pages<br/>+ service worker"]
    Q[("Offline queue<br/>IndexedDB")]
  end

  subgraph Vercel["Vercel (server only)"]
    SA["Server actions<br/>and routes"]
    P["Meal parser<br/>src/ai/"]
    T["Targets and guardrails<br/>plain code"]
  end

  subgraph Supabase
    A["Auth<br/>+ allowlist hook"]
    DB[("Postgres<br/>row-level security")]
  end

  C["Claude API"]
  U["USDA FoodData Central"]
  S["Strava API"]

  UI -- "sign in" --> A
  UI -- "forms and actions" --> SA
  Q -. "sync when online" .-> SA
  SA --> P
  P -- "split line,<br/>pick candidate" --> C
  P -- "search foods" --> U
  SA --> T
  SA -- "as the signed-in user" --> DB
  SA -- "OAuth, activities" --> S
```

- The browser only talks to Next.js. API keys and every Claude call stay on
  the server.
- Every table has `user_id` and row-level security, and the server queries as
  the signed-in user. There's no service-role key in request code.
- Strava tokens are encrypted (AES-256-GCM) before they reach the database,
  and Strava data never goes into a prompt.
- Each Claude call is logged to `ai_calls` (tokens, cost, latency, cache hits),
  which feeds the in-app **Stats** page.

### How a meal gets its numbers

1. **Saved meal?** If the line matches a saved meal's nickname or text, use it
   (no AI). Modifiers like "no rice" or "double chicken" are plain code.
2. **Split.** Claude turns the line into items with search queries.
3. **Search.** Code searches USDA for each item.
4. **Pick.** Claude picks one search result per item (or none) and estimates
   the amount.
5. **Compute.** Code multiplies the picked entry by the amount.

Claude never writes a calorie or protein number. Each step's output is checked
with a Zod schema (an id must be one of the search results, amounts must be in
range) and retried once. If that fails, the card opens for manual entry.

## Evals

`evals/cases/` holds 50 meals, each with known calories and protein. They're
either public chain or packaged-food nutrition, or made-up home meals.
`pnpm eval` runs them through a parser and reports:

- calorie and protein error (MAPE)
- parse success rate
- p50 and p95 latency
- cost per case

CI runs it on every PR that touches `src/ai/`, `src/server/nutrition/` or
`evals/`, and posts the table as a comment.

**Current results:** the real Claude parser hasn't been scored yet. CI uses
it only when the repo has `ANTHROPIC_API_KEY` and `USDA_API_KEY` secrets.
Until then CI runs the stub parser, which echoes the expected answers, so it
only shows the harness works. The latest stub run:

| Metric                  | Stub parser                          |
| ----------------------- | ------------------------------------ |
| Cases                   | 50 (34 checked against their source) |
| Parse success           | 100% (50/50)                         |
| Calorie / protein error | 0.0% / 0.0% (by construction)        |

To score the real parser locally (this calls the API and costs a little):

```bash
pnpm eval --parser claude   # writes evals/results/latest.md
```

## Guardrails

Targets and guardrails are plain, unit-tested code
(`src/lib/targets/day-type.ts`, `src/lib/weight/trend.ts`). No AI is involved.

| Guardrail                       | How it works                                                                                                                                                                                                               |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Calorie floor**               | The target never goes below the profile's floor (default 1,600 kcal; it can be set between 1,200 and 4,000). It's applied last, after every other adjustment.                                                              |
| **No deficit on long-run days** | A run of 8 mi or more (adjustable) makes a long-run day. That day's target is at least maintenance, plus half of Strava's calorie estimate for the run. The rest-day deficit (default 250 kcal) applies only on rest days. |
| **Weight loss rate**            | If the four-week weight trend drops faster than the allowed rate (default 0.5 lb/week), the target goes up by up to 500 kcal a day.                                                                                        |
| **Under-fueling note**          | If logged intake averages under 75% of estimated maintenance for two weeks, the weight card says so, in neutral words.                                                                                                     |
| **Neutral display**             | No red numbers and no guilt wording. Going past a target shows as a plain "+N". The weight card shows only the smoothed trend, never daily changes.                                                                        |
| **AI numbers**                  | Claude only picks from database results; code computes every number (see above).                                                                                                                                           |
| **Cost**                        | Prompts are static so they cache. The demo account is capped at 10 parses a day.                                                                                                                                           |

Each target comes with a short reason on the home screen, for example
"Long run (10.0 mi) · no deficit".

## Stack

Next.js (App Router, TypeScript) on Vercel · Tailwind + shadcn/ui · Supabase
(Auth, Postgres, RLS) · Claude API (server-side only) · USDA FoodData Central
· Strava API · Sentry (no personal data in reports).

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

## Using Forkcast from Claude

Forkcast is also a custom connector for claude.ai: log meals, check what's
left for the day and fix mistakes from a Claude chat, on the web or the iPhone
app. Claude picks USDA entries and amounts; Forkcast computes the numbers and
never shares workouts or Strava data. Setup, the tool list and a copy-paste
Claude Project prompt are in [docs/claude-connector.md](docs/claude-connector.md).

## "Log in Forkcast" links

`https://<your-app>/?log=<what you ate>` opens the home screen with that line
already looked up, so saving it is one tap. Add `&day=YYYY-MM-DD` for an
earlier day (up to a week back). Nothing is saved until you tap Save, and the
line survives the sign-in page if you're signed out.

Handy from a Claude chat: ask Claude to "give me a Forkcast link for that
meal", with `https://<your-app>/?log=` in the chat's instructions.

## Deleting an account

**Account → Delete account** (type `delete` to confirm) does three things:

- It revokes Strava access.
- It removes the login, which deletes every row of the user's data with it.
- It signs out.

It runs as the user through `delete_my_account()`, a database function that can
only delete the caller's own account. The demo account can't be deleted.

## Checks

```bash
pnpm typecheck && pnpm lint && pnpm test
```

CI also runs a production build and a gitleaks secret scan on every pull request.
