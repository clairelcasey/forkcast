# Using Forkcast from Claude

Forkcast can be added to claude.ai as a **custom connector**. Then you can log
meals, read the day's targets and fix mistakes from a Claude chat, on the web
or in the iPhone app, without switching to Forkcast.

The chat handles the conversation: photos, menus, "what should I order?".
Forkcast keeps the record and works out every number itself.

## Set it up (once)

1. **Supabase dashboard** (production project), Authentication → OAuth Server:
   - turn the OAuth 2.1 server on;
   - set the authorization path to `/oauth/consent`;
   - create an OAuth app as a **Public** client (PKCE, no secret) with the
     redirect URL `https://claude.ai/api/mcp/auth_callback`. Copy its client ID.
2. **claude.ai**: Connectors (in Settings or Customize) → **Add custom connector**.
   - URL: `https://<your-app>/api/mcp`
   - Advanced settings: paste the client ID as the OAuth client ID and leave
     the secret blank.
3. Click **Connect**, sign in to Forkcast, and tap **Allow** on the consent
   page.

The demo account can't connect. To disconnect, remove the connector in
claude.ai.

## What Claude can do

| Tool                         | What it does                                                                                                                   |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `get_today`                  | The day type, protein and calorie targets, what's eaten, what's left, the day's meals and skin entries. Any past day.          |
| `find_saved_meals`           | Meals you've logged before, by name or nickname, or the ones you usually eat around now.                                       |
| `log_saved_meal`             | Logs a saved meal again with its stored numbers. Half, double, etc.                                                            |
| `search_foods`               | Searches USDA, with household measures ("1 cup = 158 g").                                                                      |
| `log_meal`                   | Saves USDA entries and gram amounts. Forkcast looks each entry up again and computes the numbers.                              |
| `log_label_item`             | Saves numbers printed on a package label or a chain's nutrition page, after checking they add up.                              |
| `log_estimate`               | Saves calories and protein the user gives, or, only while USDA isn't answering, Claude's own estimate (marked as one).         |
| `add_weigh_in`               | A weigh-in for now, in lb or kg.                                                                                               |
| `log_run`                    | A run you tell it about (when Strava didn't record it).                                                                        |
| `log_workout`                | A Pilates or strength session (when Strava didn't record it), with your own note. The note stays in the app.                   |
| `get_history`                | Each day of a range against its targets, plus averages, the weight trend and skin log days. Up to 92 days per call.            |
| `set_time_zone`              | Sets the time zone that decides each log's day, and lists last week's meals that land on another day in it.                    |
| `set_protein_target`         | Changes the daily protein target: the same every day, or per day type. The answer gives the old targets.                       |
| `move_meal`                  | Moves meals to another day (today or up to 7 days back), keeping their time of day.                                            |
| `log_skin`                   | A pimple, breakout or note for the skin log (count, areas and notes optional), today or up to 7 days back.                     |
| `skin_patterns`              | Foods eaten before flare-ups more often than before clear days (default last 90 days, 1–3 days before; both adjustable).       |
| `recent_logs`                | Meals, weigh-ins, hand-entered workouts (kind only) and skin entries, with ids, and the first day logged.                      |
| `undo_log`                   | Removes one of those. Claude asks first.                                                                                       |
| `preview_recipe`             | A recipe's numbers before saving: each ingredient line with its USDA entry and numbers for the whole recipe, plus one serving. |
| `save_recipe`                | Saves a recipe (link, picture link, title, yield, servings, ingredient lines, your notes) and a saved meal for one serving.    |
| `list_recipes`, `get_recipe` | Your recipes, with per-serving numbers and the breakdown by ingredient.                                                        |
| `update_recipe_servings`     | Changes how many servings a recipe makes; earlier logs keep their numbers.                                                     |

What Claude never gets: workouts or Strava data (it sees only the day type
and the targets; a hand-entered session shows up in `recent_logs` only as
"Strength session entered by hand", never with its note or a distance), and
nothing from another account. Every call runs as you,
under row-level security, and is recorded in `connector_calls` (tool, ok or
error, time taken; never what you typed).

claude.ai keeps its own copy of the tool list. After Forkcast adds or changes
a tool, disconnect and reconnect Forkcast in Settings → Connectors (or remove
and add it again), then start a new chat.

Saving asks you to tap **Allow** in the chat, unless you've told claude.ai to
always allow that tool.

## Claude Project instructions

For the best results, make a Claude Project called "Forkcast", turn the
connector on for it, and paste this into the project's instructions:

```text
You help me log food in Forkcast through the Forkcast connector. Accuracy
matters more than speed.

Logging a meal:
1. Check find_saved_meals first. If I've had it before and nothing changed,
   log it with log_saved_meal (portion 0.5 for half, 2 for double).
2. Otherwise ask before guessing: portion size, cooked or dry/raw weight,
   cooking oil or butter, sauces and dressing, brand. Ask as many questions as
   you need, a few at a time.
3. search_foods for each item, one at a time, with a plain name that includes
   how it was cooked. Pick the entry that matches how I measured it, and turn
   cups, pieces or servings into grams with that entry's household measures or
   label serving.
4. Show me the items and amounts you plan to save, then call log_meal.
5. If nothing in USDA fits, tell me and ask. Never make up numbers.

Packaged food: if I show you the label, use log_label_item with the numbers
exactly as printed. Chain restaurants: use log_label_item only with numbers
from the chain's own nutrition page, and include its link. Never use
log_label_item for estimates or home cooking.

Eating out: use get_today to see what's left for the day, then suggest up to
three orders that fit, each with one easy swap (for example dressing on the
side). For chains, use their published nutrition. For a menu photo or link
from an independent spot, read only what's there; if it's unreadable, ask for
a better photo or the link instead of guessing dishes.

Recipes: when I share a recipe link, screenshot or notes, keep the title,
link, yield, the ingredient lines exactly as written, and the cooking steps as
written, one per entry (Forkcast keeps them privately and converts units for
my kitchen scale; don't convert them yourself). Ask how many
servings I split it into, which brands I use, whether amounts are dry or
cooked, and how much oil or marinade ends up thrown out. search_foods every
line, show me preview_recipe's table, fix anything I correct, then
save_recipe. When you read the recipe page, pass its main picture link
(og:image) as image_url. To log a serving, use the recipe's saved meal with
log_saved_meal.

Mistakes: find the entry with recent_logs and remove it with undo_log after I
confirm.

Tone: short and neutral. No judgment about what or how much I ate.
```

## How it works

```
claude.ai chat ──(MCP over HTTPS, OAuth token)──▶ Forkcast /api/mcp (Vercel)
                                                    │  runs as the signed-in user (RLS)
                                                    ├─▶ USDA FoodData Central
                                                    └─▶ Supabase Postgres
```

- The endpoint is an MCP server (`mcp-handler`, stateless Streamable HTTP) in
  `src/app/api/mcp/route.ts`; tools are in `src/server/mcp/`, with the plain
  logic in `src/lib/connector/`.
- Sign-in is Supabase's OAuth 2.1 server. The access token is an ordinary
  Supabase user token with a `client_id` claim; browser session tokens are
  refused. No service role.
- Claude sends food ids and grams, never calories or protein. Label numbers
  are the one exception and must pass a 4/4/9 calorie check.
- Meals saved this way show "from Claude" in the app's list (and "label
  numbers" when they came from a label).
