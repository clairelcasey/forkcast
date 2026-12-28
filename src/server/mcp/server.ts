import "server-only";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { DEFAULT_HISTORY_DAYS } from "@/lib/connector/history";
import { logItemSchema, MAX_ITEMS } from "@/lib/connector/log-meal";
import { labelItemSchema } from "@/lib/connector/label";
import { ESTIMATE_BY, estimateItemSchema } from "@/lib/meals/estimate";
import {
  MAX_SKIN_COUNT,
  MAX_SKIN_NOTE,
  SKIN_AREAS,
  SKIN_KINDS,
} from "@/lib/skin/skin";
import {
  DEFAULT_LAG,
  MAX_LAG_DAYS,
  MAX_PATTERN_DAYS,
  MIN_PATTERN_DAYS,
  PATTERN_DAYS,
  patternOptions,
} from "@/lib/skin/patterns";
import {
  MAX_INGREDIENTS,
  MAX_SERVINGS,
  MAX_STEP_LENGTH,
  MAX_STEPS,
  recipeIngredientInputSchema,
} from "@/lib/recipes/recipe";
import {
  MAX_RECENT_DAYS,
  MAX_SAVED_PORTION,
  MIN_SAVED_PORTION,
  undoSchema,
} from "@/lib/connector/logs";
import {
  logEstimateTool,
  logLabelTool,
  logMealTool,
  searchFoodsTool,
} from "./foods";
import { getTodayTool } from "./get-today";
import { getHistoryTool } from "./history";
import {
  addWeighInTool,
  findSavedMealsTool,
  logRunTool,
  logSavedMealTool,
  logWorkoutTool,
  recentLogsTool,
  undoLogTool,
} from "./logs";
import {
  getRecipeTool,
  listRecipesTool,
  previewRecipeTool,
  saveRecipeTool,
  updateRecipeServingsTool,
} from "./recipes";
import { MANUAL_SESSION_TYPES, MAX_WORKOUT_NOTE } from "@/lib/workouts/manual";
import {
  MAX_PROTEIN_TARGET_G,
  MIN_PROTEIN_TARGET_G,
} from "@/lib/targets/protein";
import { setProteinTargetTool } from "./protein-targets";
import { runTool } from "./run-tool";
import { logSkinTool, skinPatternsTool } from "./skin";
import { moveMealTool, setTimeZoneTool } from "./time-zone";

/** Guidance claude.ai sees when it connects (rule 5: accuracy first). */
export const SERVER_INSTRUCTIONS = `Forkcast is the user's nutrition log. It stores meals and works out every number itself from USDA entries; never invent or estimate calories or protein yourself.
Before searching USDA, try find_saved_meals: a meal the user has logged before is logged again with log_saved_meal (portion 0.5 for half, 2 for double), using the numbers it was saved with.
To log a new meal: ask as many questions as you need first (portion size, cooked or dry/raw weight, cooking fat, brand). Then search_foods for each item, pick the entry that matches how it was measured (e.g. "cooked" rice for cooked cups), convert to grams with the entry's household measures or label serving, and call log_meal. If no entry fits, say so and ask instead of guessing.
If the user gives their own calories and protein, log them with log_estimate (by: "user"). If search_foods or log_meal fails because USDA isn't answering, don't make the user wait or retry: estimate each item yourself and save it right away with log_estimate (by: "claude"), mentioning in a few words that the numbers are estimates. Never estimate while USDA works.
Packaged foods with a nutrition label the user shows you, and chain restaurant items with a published nutrition page, go through log_label_item with the numbers exactly as printed. Never use it for estimates or for home-cooked food.
Recipes: to add one, read the link, screenshot or notes the user gives you (store the title, link, yield, ingredient lines exactly as written, and the cooking steps as written, which Forkcast keeps privately for the user's cooking view), ask about servings, brands, dry vs cooked weights and oil left in the pan, search_foods for every line, show preview_recipe's table, then save_recipe (with the page's picture link as image_url when you read a recipe page). Log a serving with the recipe's saved_meal_id and log_saved_meal.
Weigh-ins go through add_weigh_in, runs the user tells you about through log_run, and Pilates or strength sessions through log_workout (with the user's own words as an optional note, kept for their app only). Pimples, breakouts and other notes go in the skin log with log_skin; skin_patterns lists foods that show up more often before flare-ups (patterns in the user's logs, not causes: never present them as medical advice). get_today shows any single day (today or any past day). get_history gives daily totals against targets and averages for any range (up to 92 days per call, paging back with more_before). recent_logs lists individual past logs (meals, weigh-ins, hand-entered workouts, skin entries) for any range and gives the first day ever logged. To fix a mistake, find the log with recent_logs and remove it with undo_log after the user confirms.
Days follow the user's time zone: get_today shows it and the local time there. If that local time doesn't match the user's, ask where they are and call set_time_zone, then offer to move the meals it lists with move_meal. A meal on the wrong day moves with move_meal.
Protein targets change only when the user asks, with set_protein_target (every_day for the same target daily, or per day type).
Targets come from plain code; Forkcast never shares workout or Strava details.`;

const daySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .describe("A past day (YYYY-MM-DD, up to 7 days back). Leave out for today.");

const proteinTarget = z
  .number()
  .int()
  .min(MIN_PROTEIN_TARGET_G)
  .max(MAX_PROTEIN_TARGET_G)
  .optional();

const WRITE = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
} as const;

export function registerTools(server: McpServer) {
  server.registerTool(
    "get_today",
    {
      title: "A day's targets and meals",
      description:
        "One day's type, protein and calorie targets, what's been eaten, what's left, the meals logged and any skin log entries. Defaults to today in the user's time zone; `day` (YYYY-MM-DD) can be any past day. For several days or averages, use get_history.",
      inputSchema: z.object({
        day: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe("A past day, YYYY-MM-DD. Leave out for today."),
      }),
      annotations: {
        readOnlyHint: true,
        openWorldHint: false,
      },
    },
    ({ day }, ctx) =>
      runTool("get_today", ctx, (db, user) =>
        getTodayTool(db, user.userId, day),
      ),
  );

  server.registerTool(
    "search_foods",
    {
      title: "Search USDA foods",
      description:
        'Searches USDA FoodData Central. Returns entries with a food_id, nutrition per 100 g (or 100 ml), the label serving for branded foods, and household measures (e.g. "1 cup = 158 g") for generic foods. Search one item at a time with a plain name; include the preparation ("rice white cooked", "chicken breast roasted").',
      inputSchema: z.object({
        query: z.string().trim().min(2).max(100),
        limit: z
          .number()
          .int()
          .min(1)
          .max(8)
          .default(5)
          .describe("Entries per group (generic and branded)."),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    ({ query, limit }, ctx) =>
      runTool("search_foods", ctx, () => searchFoodsTool(query, limit)),
  );

  server.registerTool(
    "log_meal",
    {
      title: "Log a meal",
      description:
        "Saves a meal to Forkcast. Each item is a food_id from search_foods and the amount eaten in that entry's unit (g or ml). Forkcast looks every entry up again in USDA and computes the calories and protein itself; nothing is saved if any item is invalid. Ask the user about anything unclear before calling this. Returns what was saved and what's left for the day.",
      inputSchema: z.object({
        description: z
          .string()
          .trim()
          .min(1)
          .max(200)
          .describe(
            'The meal as the user would type it, e.g. "2 eggs and toast". Becomes a saved meal for next time.',
          ),
        items: z.array(logItemSchema).min(1).max(MAX_ITEMS),
        day: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe(
            "A past day (YYYY-MM-DD, up to 7 days back). Leave out for today.",
          ),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (input, ctx) =>
      runTool("log_meal", ctx, (db, user) =>
        logMealTool(db, user.userId, input),
      ),
  );

  server.registerTool(
    "log_label_item",
    {
      title: "Log from a nutrition label",
      description:
        "Saves foods whose numbers are printed by the maker: a nutrition label the user photographed or read out, or a chain's published nutrition page. Copy calories, protein, carbs and fat exactly as printed for one serving, and say how many servings were eaten. Forkcast checks the numbers add up and saves nothing if they don't. Never use this for estimates or home-cooked food: use search_foods and log_meal.",
      inputSchema: z.object({
        description: z
          .string()
          .trim()
          .min(1)
          .max(200)
          .describe('What the user would type, e.g. "chobani strawberry".'),
        items: z.array(labelItemSchema).min(1).max(MAX_ITEMS),
        day: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe(
            "A past day (YYYY-MM-DD, up to 7 days back). Leave out for today.",
          ),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (input, ctx) =>
      runTool("log_label_item", ctx, (db, user) =>
        logLabelTool(db, user.userId, input),
      ),
  );

  server.registerTool(
    "log_estimate",
    {
      title: "Log a meal from estimates",
      description:
        'Saves a meal with estimated calories and protein, marked as an estimate. by "user": numbers the user gave you themselves ("about 500 calories, 30 g protein"); copy them, don\'t adjust. by "claude": your own estimate, ONLY after search_foods or log_meal failed because USDA isn\'t answering (Forkcast checks); save it without asking and mention briefly that the numbers are estimates. Use log_meal whenever USDA works, and log_label_item for printed labels.',
      inputSchema: z.object({
        description: z
          .string()
          .trim()
          .min(1)
          .max(200)
          .describe(
            'The meal as the user would type it, e.g. "2 steak tacos".',
          ),
        by: z.enum(ESTIMATE_BY),
        items: z.array(estimateItemSchema).min(1).max(MAX_ITEMS),
        day: daySchema,
      }),
      annotations: WRITE,
    },
    (input, ctx) =>
      runTool("log_estimate", ctx, (db, user) =>
        logEstimateTool(db, user.userId, input),
      ),
  );

  server.registerTool(
    "find_saved_meals",
    {
      title: "Find saved meals",
      description:
        "Meals the user has logged before, matched by name or nickname (fuzzy). Leave out `query` for the ones usually eaten around this time of day. Each has a saved_meal_id, its items and numbers. Log one with log_saved_meal.",
      inputSchema: z.object({
        query: z
          .string()
          .trim()
          .min(2)
          .max(100)
          .optional()
          .describe('A name or nickname, e.g. "usual bowl" or "oatmeal".'),
        limit: z.number().int().min(1).max(10).default(5),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ query, limit }, ctx) =>
      runTool("find_saved_meals", ctx, (db, user) =>
        findSavedMealsTool(db, user.userId, query, limit),
      ),
  );

  server.registerTool(
    "log_saved_meal",
    {
      title: "Log a saved meal",
      description:
        "Logs a saved meal from find_saved_meals again, with the numbers it was saved with. `portion` scales the whole meal (0.5 = half, 2 = double). If the user changed something (no rice, different amount), log it as a new meal with search_foods and log_meal instead.",
      inputSchema: z.object({
        saved_meal_id: z.uuid(),
        portion: z
          .number()
          .min(MIN_SAVED_PORTION)
          .max(MAX_SAVED_PORTION)
          .default(1),
        day: daySchema,
      }),
      annotations: WRITE,
    },
    (input, ctx) =>
      runTool("log_saved_meal", ctx, (db, user) =>
        logSavedMealTool(db, user.userId, input),
      ),
  );

  server.registerTool(
    "add_weigh_in",
    {
      title: "Add a weigh-in",
      description:
        "Saves a weigh-in for now, as the user read it off the scale.",
      inputSchema: z.object({
        weight: z.number().positive().max(900),
        unit: z.enum(["lb", "kg"]),
      }),
      annotations: WRITE,
    },
    (input, ctx) =>
      runTool("add_weigh_in", ctx, (db, user) =>
        addWeighInTool(db, user.userId, input),
      ),
  );

  server.registerTool(
    "log_run",
    {
      title: "Log a run",
      description:
        "Saves a run the user tells you about (for runs not synced from Strava), which can change the day's targets. Returns the day's updated targets.",
      inputSchema: z.object({
        distance: z.number().positive().max(160),
        unit: z.enum(["mi", "km"]),
        day: daySchema,
      }),
      annotations: WRITE,
    },
    (input, ctx) =>
      runTool("log_run", ctx, (db, user) => logRunTool(db, user.userId, input)),
  );

  server.registerTool(
    "log_workout",
    {
      title: "Log Pilates or strength",
      description:
        "Marks a Pilates or strength session done (for sessions Strava didn't record), which can change the day's targets. Once per type per day; calling again only replaces the note. Put what the user said about it in `note`, in their words (e.g. \"legs, leg press and rows\"); Forkcast keeps it for their app and never shows it back. Returns the day's updated targets.",
      inputSchema: z.object({
        type: z
          .enum(MANUAL_SESSION_TYPES)
          .describe(
            '"pilates" (mat or reformer) or "strength" (weights, machines, bodyweight).',
          ),
        note: z
          .string()
          .max(MAX_WORKOUT_NOTE)
          .optional()
          .describe(
            "The user's own words about the session, if they gave any.",
          ),
        day: daySchema,
      }),
      annotations: { ...WRITE, idempotentHint: true },
    },
    (input, ctx) =>
      runTool("log_workout", ctx, (db, user) =>
        logWorkoutTool(db, user.userId, input),
      ),
  );

  server.registerTool(
    "set_time_zone",
    {
      title: "Set the time zone",
      description:
        "Sets the user's time zone (an IANA name like America/Los_Angeles), which decides what day \"today\" is and which day each log falls on. get_today shows the current one and its local time: if that doesn't match the user's own time, ask where they are and set it. The answer lists last week's meals that land on another day in the new zone; offer to move them with move_meal.",
      inputSchema: z.object({
        time_zone: z
          .string()
          .trim()
          .min(1)
          .max(64)
          .describe('IANA name, e.g. "America/Los_Angeles", "Europe/London".'),
      }),
      annotations: { ...WRITE, idempotentHint: true },
    },
    (input, ctx) =>
      runTool("set_time_zone", ctx, (db, user) =>
        setTimeZoneTool(db, user.userId, input),
      ),
  );

  server.registerTool(
    "set_protein_target",
    {
      title: "Set the protein target",
      description:
        "Changes the user's daily protein target in grams: `every_day` for the same target daily, or one or more day types (a day type wins over every_day). Day types left out keep their target. Only when the user asks for it; confirm the number first. The answer gives the old targets, to change back.",
      inputSchema: z.object({
        every_day: proteinTarget.describe("Grams, for all day types."),
        rest: proteinTarget.describe("Grams on rest days."),
        strength: proteinTarget.describe("Grams on Pilates or strength days."),
        run: proteinTarget.describe("Grams on run days."),
        long_run: proteinTarget.describe("Grams on long-run days."),
      }),
      annotations: { ...WRITE, idempotentHint: true },
    },
    (input, ctx) =>
      runTool("set_protein_target", ctx, (db, user) =>
        setProteinTargetTool(db, user.userId, input),
      ),
  );

  server.registerTool(
    "move_meal",
    {
      title: "Move meals to another day",
      description:
        "Moves logged meals to another day (today or up to 7 days back), keeping their time of day, e.g. a dinner that landed on the next day. Ids come from recent_logs, set_time_zone or the tool that logged them. Confirm with the user first.",
      inputSchema: z.object({
        meals: z
          .array(
            z.object({
              id: z.uuid(),
              day: z
                .string()
                .regex(/^\d{4}-\d{2}-\d{2}$/)
                .describe("The day it belongs to, YYYY-MM-DD."),
            }),
          )
          .min(1)
          .max(20),
      }),
      annotations: { ...WRITE, idempotentHint: true },
    },
    (input, ctx) =>
      runTool("move_meal", ctx, (db, user) =>
        moveMealTool(db, user.userId, input),
      ),
  );

  server.registerTool(
    "log_skin",
    {
      title: "Add to the skin log",
      description:
        'Saves a pimple, a breakout (several at once, a flare-up) or a note to the skin log, so food patterns can be looked at later with skin_patterns. Add the user\'s own words as `note` (e.g. "sore, under the skin", "stressed this week", "new moisturizer"); kind "note" saves just a note. Ask where it is if the user wants that tracked, but don\'t insist.',
      inputSchema: z.object({
        kind: z
          .enum(SKIN_KINDS)
          .describe('"pimple", "breakout", or "note" for a note only.'),
        count: z
          .number()
          .int()
          .min(1)
          .max(MAX_SKIN_COUNT)
          .optional()
          .describe("How many pimples, if the user said."),
        areas: z
          .array(z.enum(SKIN_AREAS))
          .max(SKIN_AREAS.length)
          .optional()
          .describe("Where, if the user said."),
        note: z
          .string()
          .trim()
          .max(MAX_SKIN_NOTE)
          .optional()
          .describe(
            'Anything else the user wants noted, in their words. Required for kind "note".',
          ),
        day: daySchema,
      }),
      annotations: WRITE,
    },
    (input, ctx) =>
      runTool("log_skin", ctx, (db, user) =>
        logSkinTool(db, user.userId, input),
      ),
  );

  server.registerTool(
    "skin_patterns",
    {
      title: "Skin and food patterns",
      description:
        "Compares the skin log with the meals log (by default the last 90 days, foods eaten 1 to 3 days before): foods eaten before a pimple or breakout more often than before clear days (days without a skin entry count as clear). Plain counts from the user's own logs, not causes or medical advice; say so when sharing them. Says when there isn't enough logged yet.",
      inputSchema: z.object({
        days: z
          .number()
          .int()
          .min(MIN_PATTERN_DAYS)
          .max(MAX_PATTERN_DAYS)
          .default(PATTERN_DAYS)
          .describe(
            "How many days back to look (from the first skin entry at most).",
          ),
        lag_from: z
          .number()
          .int()
          .min(0)
          .max(MAX_LAG_DAYS)
          .default(DEFAULT_LAG.from)
          .describe(
            "Foods eaten this many days before count, through lag_to. 0 = the same day.",
          ),
        lag_to: z
          .number()
          .int()
          .min(0)
          .max(MAX_LAG_DAYS)
          .default(DEFAULT_LAG.to),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (input, ctx) =>
      runTool("skin_patterns", ctx, (db, user) =>
        skinPatternsTool(
          db,
          user.userId,
          patternOptions({
            days: input.days,
            lagFrom: input.lag_from,
            lagTo: input.lag_to,
          }),
        ),
      ),
  );

  server.registerTool(
    "recent_logs",
    {
      title: "Log history",
      description: `Meals, weigh-ins, hand-entered workouts (runs, Pilates, strength; kind only) and skin entries for a range of days, newest first, each with the kind and id undo_log needs. The last \`days\` days, or any past range with \`from\`/\`to\` (up to ${MAX_RECENT_DAYS} days per call). Every answer also gives the date of the first meal ever logged. When a range holds more than one answer's worth, it stops at a whole day and gives \`more_before\`: call again with that as \`to\`.`,
      inputSchema: z.object({
        days: z
          .number()
          .int()
          .min(1)
          .max(MAX_RECENT_DAYS)
          .default(2)
          .describe(
            "How many days back from `to` (or today). Ignored with `from`.",
          ),
        from: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe("First day of the range, YYYY-MM-DD."),
        to: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe("Last day of the range, YYYY-MM-DD. Leave out for today."),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (input, ctx) =>
      runTool("recent_logs", ctx, (db, user) =>
        recentLogsTool(db, user.userId, input),
      ),
  );

  server.registerTool(
    "get_history",
    {
      title: "Daily totals and averages",
      description: `Every day of a range, newest first: day type, calories, protein and fiber eaten against that day's targets, and the number of meals. Plus the range's averages (protein, calories, fiber against targets, days logged, days protein was reached) and the weight trend; plus the skin log's days with entries and how many had a pimple or breakout. The last \`days\` days, or any past range with \`from\`/\`to\` (up to ${MAX_RECENT_DAYS} days per call); \`more_before\` is the \`to\` for the next earlier range. Use get_today for one day's meals, recent_logs for individual entries.`,
      inputSchema: z.object({
        days: z
          .number()
          .int()
          .min(1)
          .max(MAX_RECENT_DAYS)
          .default(DEFAULT_HISTORY_DAYS)
          .describe(
            "How many days back from `to` (or today). Ignored with `from`.",
          ),
        from: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe("First day of the range, YYYY-MM-DD."),
        to: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe("Last day of the range, YYYY-MM-DD. Leave out for today."),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (input, ctx) =>
      runTool("get_history", ctx, (db, user) =>
        getHistoryTool(db, user.userId, input),
      ),
  );

  server.registerTool(
    "undo_log",
    {
      title: "Remove a log",
      description:
        "Deletes one meal, weigh-in, run, Pilates or strength session entered by hand, or skin entry by its kind and id (from recent_logs or the tool that saved it). Confirm with the user first; this can't be undone.",
      inputSchema: undoSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (input, ctx) =>
      runTool("undo_log", ctx, (db, user) =>
        undoLogTool(db, user.userId, input),
      ),
  );

  const recipeFields = {
    title: z.string().trim().min(1).max(120),
    source_url: z
      .string()
      .trim()
      .max(500)
      .optional()
      .describe("The recipe's https link, if it has one."),
    yield_text: z
      .string()
      .trim()
      .max(60)
      .optional()
      .describe('The recipe\'s own yield, e.g. "4 servings" or "8 to 12".'),
    servings: z
      .number()
      .positive()
      .max(MAX_SERVINGS)
      .describe("How many servings the user actually splits it into."),
    ingredients: z
      .array(recipeIngredientInputSchema)
      .min(1)
      .max(MAX_INGREDIENTS)
      .describe("Every ingredient line, with WHOLE-recipe amounts."),
    notes: z
      .string()
      .trim()
      .max(1000)
      .optional()
      .describe(
        "The user's own notes (changes they make), not the recipe's steps.",
      ),
    steps: z
      .array(z.string().trim().min(1).max(MAX_STEP_LENGTH))
      .max(MAX_STEPS)
      .optional()
      .describe(
        "The recipe's cooking steps, one per entry, in order and as written (amounts, temperatures and pan sizes in the recipe's own units; Forkcast converts them for the user). Kept privately for the user's cooking view, next to the recipe link. Leave out on an update to keep the saved steps; [] removes them.",
      ),
  };

  server.registerTool(
    "preview_recipe",
    {
      title: "Preview a recipe",
      description:
        "Computes a recipe's numbers without saving: each line with the USDA entry it uses and its calories, protein, carbs and fat for the whole recipe, plus a serving's numbers. Show this to the user and fix wrong picks (dry vs cooked, raw vs cooked) before save_recipe.",
      inputSchema: z.object(recipeFields),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    (input, ctx) =>
      runTool("preview_recipe", ctx, () => previewRecipeTool(input)),
  );

  server.registerTool(
    "save_recipe",
    {
      title: "Save a recipe",
      description:
        "Saves a recipe to Forkcast with a saved meal for one serving (logged with log_saved_meal). Pass recipe_id to update an existing recipe; a change to the serving makes a new version and leaves earlier logs unchanged. Every line needs a food_id, printed label numbers, or a skip (salt, water, to taste only).",
      inputSchema: z.object({
        recipe_id: z.uuid().optional(),
        ...recipeFields,
        nickname: z
          .string()
          .trim()
          .min(1)
          .max(40)
          .optional()
          .describe('A short name to log it by, e.g. "chile tofu".'),
        image_url: z
          .string()
          .trim()
          .max(1000)
          .optional()
          .describe(
            "The recipe page's main picture (its og:image link), if you read the page. https only. Forkcast stores the link and shows it on the meal; it never fetches the page. Leave out for screenshots and notes.",
          ),
      }),
      annotations: WRITE,
    },
    (input, ctx) =>
      runTool("save_recipe", ctx, (db, user) =>
        saveRecipeTool(db, user.userId, input),
      ),
  );

  server.registerTool(
    "list_recipes",
    {
      title: "List recipes",
      description:
        "The user's saved recipes with servings and per-serving numbers.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (_input, ctx) =>
      runTool("list_recipes", ctx, (_db, user) => listRecipesTool(user.userId)),
  );

  server.registerTool(
    "get_recipe",
    {
      title: "Get a recipe",
      description:
        'One recipe: link, servings, per-serving numbers, every ingredient line with its numbers for the whole recipe, notes, and the saved_meal_id to log a serving. Also where_to_trim: the lines adding the most calories per serving, and what half or three-quarters of the lower-protein ones would change, computed by Forkcast. Use it for "where can I cut this?"; suggest swaps only through search_foods and preview_recipe, and keep the wording neutral.',
      inputSchema: z.object({ recipe_id: z.uuid() }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ recipe_id }, ctx) =>
      runTool("get_recipe", ctx, (db, user) =>
        getRecipeTool(db, user.userId, recipe_id),
      ),
  );

  server.registerTool(
    "update_recipe_servings",
    {
      title: "Change a recipe's servings",
      description:
        "Changes how many servings a recipe is split into. Makes a new version of its saved meal; earlier logs keep their numbers.",
      inputSchema: z.object({
        recipe_id: z.uuid(),
        servings: z.number().positive().max(MAX_SERVINGS),
      }),
      annotations: { ...WRITE, idempotentHint: true },
    },
    (input, ctx) =>
      runTool("update_recipe_servings", ctx, (db, user) =>
        updateRecipeServingsTool(db, user.userId, input),
      ),
  );
}
