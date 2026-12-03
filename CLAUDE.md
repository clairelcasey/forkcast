# Forkcast

Personal AI nutrition tracker: a Next.js PWA installed on an iPhone home screen. One user today (allowlisted), built multi-user. The full product spec is `docs/spec.md` — read the relevant section before starting any task.

## Stack

- Next.js (App Router, TypeScript strict) on Vercel, installable as a PWA
- Tailwind + shadcn/ui, mobile-first (design for a 390px-wide iPhone screen)
- Supabase: Auth (email + password, allowlist hook), Postgres + pgvector, row-level security
- Claude API (small, fast model) called only from server routes
- USDA FoodData Central + Nutritionix/FatSecret for nutrition; Google Places; Strava API
- Package manager: pnpm

## Hard rules

1. **No secrets in code.** All keys come from environment variables; update `.env.example` (names only) when adding one. The repo is public.
2. **Every table has `user_id` and RLS policies.** Never query without the user's session; never use the service-role key in code that handles a user request unless strictly needed, and say why.
3. **Strava data never goes into an LLM prompt.** Day-type classification is plain, tested code. Connector answers give Claude the day type and targets only, never workouts or distances.
4. **API keys and AI calls stay server-side.** The client calls Next.js server routes only.
5. **Claude never invents nutrition numbers.** It picks from nutrition-database search results and estimates portions; validate its output with a Zod schema, retry once, then fall back to manual entry. The one exception is numbers printed by the maker (a package label or a chain's published nutrition page), copied as printed through the connector's `log_label_item` and checked for consistency (`src/lib/connector/label.ts`); they are stored as `source = 'label'`.
6. **Log every Claude call** to `ai_calls` (purpose, model, tokens, cost, latency, cache hit/miss, error). Connector tool calls (Claude chats aren't Forkcast's API calls) go to `connector_calls` (tool, ok/error, latency; never inputs).
7. **Guardrails are not optional:** calorie floor, no deficit on long-run days, no red numbers or guilt wording in the UI.
8. **Seed and demo data are fake.** Never commit real meals, weights or personal data.

## Workflow

- Work from one GitHub Issue at a time (`gh issue view <n>`). Branch `issue-<n>-short-name`, small PRs, link the issue in the PR body.
- Before opening a PR: `pnpm typecheck && pnpm lint && pnpm test` pass. If you changed anything under `src/ai/` (prompts, schemas, model choice), run `pnpm eval` and paste the summary into the PR.
- Database changes go in `supabase/migrations/` as SQL, including RLS policies.
- Ask before adding a new third-party service or dependency that costs money.
- Keep UI copy short and neutral.

## Commands

- `pnpm dev` — run locally (needs `.env.local`; copy `.env.example`)
- `pnpm typecheck`, `pnpm lint`
- `pnpm test` — unit tests (Vitest; files named `*.test.ts` next to the code)
- `pnpm build` — production build (CI runs it with placeholder Supabase env)
- `pnpm eval [--parser stub|claude] [--only id,id]` — run every case in `evals/cases/` through a meal parser; prints metrics and writes `evals/results/latest.md` for the PR. `--parser claude` calls the real API (needs `ANTHROPIC_API_KEY` and `USDA_API_KEY`) and costs money; the stub only checks the harness
- `pnpm exec supabase start` / `pnpm exec supabase db reset` — local Supabase stack (needs Docker); applies `supabase/migrations/`
- `pnpm db:types` — regenerate `src/lib/supabase/database.types.ts` from the local database

## Project notes

- Next.js 16: `middleware` is now `src/proxy.ts`, and `cacheComponents` is on, so anything that reads cookies/session must render inside `<Suspense>`. APIs differ from older training data: check `node_modules/next/dist/docs/` (see `AGENTS.md`).
- Supabase clients: `src/lib/supabase/server.ts` (server, acts as the user) and `client.ts` (browser). Use `getCurrentUser()` (verified claims) for auth checks, never the unverified session.
- shadcn/ui components live in `src/components/ui/`. Add more with `pnpm dlx shadcn@latest add <name>` (style `new-york`, see `components.json`).
- Sentry options are shared in `sentry.shared.ts` and keep personal data (bodies, cookies, AI inputs) out of reports. Keep it that way.
- **After every migration**, run `pnpm exec supabase db reset` then `pnpm db:types`, and commit the regenerated `database.types.ts` with the migration. Both Supabase clients are typed with it, so a stale file hides schema mistakes.
- Plain-code logic (day types, targets, guardrails) gets unit tests.
- CI: `.github/workflows/eval.yml` runs `pnpm eval` on PRs touching `src/ai/**`, `src/server/nutrition/**` or `evals/**` and comments the summary; it uses the real parser only when the repo has `ANTHROPIC_API_KEY` and `USDA_API_KEY` secrets.
- Eval cases (`evals/cases/<id>.json`, schema in `evals/schema.ts`) use only public chain/packaged nutrition or made-up home meals. Totals must equal the sum of items. Set `checked_on` only after checking the numbers against the source.
- Offline: `public/sw.js` caches the app shell and the last home page (production only; cleared on sign-out). Meals saved offline wait in IndexedDB (`src/lib/offline/queue.ts`) and sync through `saveMealLog`; `client_id` makes retries safe. The server stays the source of truth.
- Meal parsing (`src/ai/claude-parser.ts`): Claude splits the line into search queries, code searches USDA (`src/server/nutrition/`), Claude picks a candidate id and an amount, code computes the numbers. Prompts in `src/ai/prompts.ts` stay static so they cache; model and prices in `src/ai/models.ts`.
- Saved meals (`src/server/saved-meals.ts`): matched by nickname, then by normalized text (`mealMatchKey`), before any AI call. Modifiers ("usual bowl, no rice") are plain code in `src/lib/meals/modifiers.ts`. Changing a saved meal makes a new version (`version_saved_meal`); old versions stay for the logs that used them.
- Suggestions: fuzzy matching is Postgres `pg_trgm` (`search_saved_meals`), not embeddings (a local model is over Vercel's function size limit; Anthropic has no embeddings API). Type-ahead shows matches ≥ 0.4, "Same as …?" asks at ≥ 0.6. "Log again" chips are ranked by time of day, weekday, recency and frequency (`src/lib/meals/suggest.ts`).
- Strava (`src/server/strava/`): OAuth via `/api/strava/connect` and `/callback` (state cookie). Tokens are AES-256-GCM encrypted with `TOKEN_ENCRYPTION_KEY` and reach the DB only through `save_strava_connection` / `strava_tokens` (security definer, the caller's own row); the token columns stay unreadable to the client. No service role. Activities map to workouts in plain code (`src/lib/strava/map.ts`); never send Strava data to an LLM.
- The allowlist is `public.allowed_users`, enforced by the `hook_before_user_created` auth hook.
- Stats (`/stats`, `src/server/stats.ts`, math in `src/lib/stats/stats.ts`): read from the user's own `meal_logs` and `ai_calls` under RLS. A confirm card from the AI or a saved meal stores what it first showed (`parsed_*`, `edited`, `parse_ms`); "edited" ignores folding portions into numbers (`src/lib/meals/edits.ts`). Cards whose calories changed > 25% are listed as candidate eval cases, only in the app: rewrite them as fake or public meals before adding to `evals/cases/`.
- Demo account (`src/lib/demo/`, `src/server/demo.ts`): `allowed_users.is_demo` is copied to `profiles.is_demo` at sign-up, and a trigger stops users changing it. "Try the demo" and `pnpm seed:demo` reseed it as the demo user (no service role); seeding refuses non-demo accounts. Demo data is generated from made-up meals in `src/lib/demo/data.ts`. Demo accounts get `DEMO_DAILY_PARSE_LIMIT`, no Strava and no account deletion.
- Days (`src/lib/meals/days.ts`): the home screen shows `?day=YYYY-MM-DD` up to `MAX_DAYS_BACK` (7) days back. The confirm card always has a day picker; `saveMealLog` takes `date` (logged at the same local time of day on that date). Tapping a logged meal opens it for editing (`updateMealLog`): only that log changes, and its `parsed_*`/`edited` columns keep describing the card before its first save. The service worker caches only today's home page.
- Account deletion (`/account`, `src/app/account/actions.ts`): revokes Strava (best effort), then `delete_my_account()` (security definer) deletes the caller's own `auth.users` row, and every table cascades from it. No service role. The email stays on `allowed_users`. Demo accounts are refused.
- Weekly review (`src/lib/review/weekly.ts`, `src/server/review.ts`): plain code over the last full Monday–Sunday week. It shows on the home screen on Mondays (today only) and any day at `/review`. Targets come from `day_targets`, or are computed for days never opened. One suggestion, chosen by fixed rules; the under-target guardrail comes first.
- "Log in Forkcast" links (`src/lib/meals/log-link.ts`): `/?log=<line>` (optional `&day=`) opens the confirm card already looked up, then removes `log` from the address. Nothing is saved until the card is. The proxy and sign-in form carry `log` through `/login`.
- claude.ai connector (issue #55, `docs/claude-connector.md`, `src/app/api/mcp/route.ts`, `src/server/mcp/`): an MCP server (`mcp-handler`, stateless Streamable HTTP) that claude.ai adds as a custom connector. Sign-in is the Supabase OAuth 2.1 server (enabled in `supabase/config.jsonc` locally; in the dashboard for production) with the consent page at `/oauth/consent`; sign-in carries the consent page through `/login?next=` (only that path, `src/lib/connector/consent-path.ts`). The bearer token is a normal Supabase user token: `verifyAccessToken` checks it with `getClaims` and requires a `client_id` claim (browser session tokens are refused), and tools query through `tokenClient(token)` under RLS. No service role. Every tool runs through `runTool`, which refuses the demo account and logs tool, ok/error code and latency (never inputs) to `connector_calls`. Tool answers never include workouts or Strava data (`src/lib/connector/today.ts` uses `DayTargets.adjusted`, not the reason line). Token audience is `authenticated` (Supabase doesn't bind it to the resource). Connector tools run inside `runWithClient` (`src/lib/supabase/scoped.ts`), so `createClient()` returns the token's client and the usual server helpers work unchanged. Food tools (`src/server/mcp/foods.ts`, plain code in `src/lib/connector/log-meal.ts`): `search_foods` returns USDA entries with household measures (`getFoods`, USDA lookup by id); `log_meal` takes `food_id` + grams/ml only, looks every entry up again in USDA and computes the numbers (rule 5). Those meals are `source = 'ai'`, `via = 'connector'` ("from Claude" in the list). `log_label_item` saves printed label/published numbers after a 4/4/9 kcal consistency check (`labelProblem`); items carry `label: {kind, source_url}` and the list shows "label numbers". Connector tools share `saveConnectorMeal` (insert, saved meal, day totals). Logging tools (`src/server/mcp/logs.ts`, plain code in `src/lib/connector/logs.ts`): `find_saved_meals` / `log_saved_meal` (re-logs a saved meal with its stored numbers, `portion` ¼–4, `source = 'cache'`), `add_weigh_in`, `log_run` (manual run; answers show only the day type and targets), `recent_logs` (runs shown only as "Run entered by hand") and `undo_log` (meal, weigh-in or manual run; never Strava activities). Write answers include the log id for undo.
- Home-cooked meals (issue #47): `pnpm home-meals:sql <meals.json> <email> <out.sql>` turns a reviewed recipe list (USDA entry or package-label numbers per ingredient, whole-recipe amounts, servings) into per-serving saved meals and a private SQL file the owner runs in the Supabase SQL editor (safe to rerun). The JSON and SQL hold personal data: keep them outside the repo. Logic in `src/lib/recipes/home-meals.ts`. Recipes (issue #56, `recipes` table, math in `src/lib/recipes/recipe.ts`): link, title, yield, servings, ingredient lines with whole-recipe per-line numbers (jsonb), notes; never the instructions. `save_recipe` (security invoker) saves the recipe and its one active saved meal (`saved_meals.recipe_id`) in one transaction, adopting an older saved meal with the same match key, and versions the meal when the serving changes. Lines without a USDA entry (or printed label numbers) are refused; only salt, water and "to taste" lines may be skipped. Connector tools (`src/server/mcp/recipes.ts`, helpers in `src/server/recipes.ts`, text in `src/lib/recipes/view.ts`): `preview_recipe`, `save_recipe`, `list_recipes`, `get_recipe`, `update_recipe_servings`; a serving is logged with `log_saved_meal`. App: `/recipes` and `/recipes/[id]` (read views; "Log a serving" is a `/?log=<title>` link that hits the saved meal; changing servings is `changeServings`, plain math). No in-app add form and no fetching of recipe pages.
