import "server-only";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { logItemSchema, MAX_ITEMS } from "@/lib/connector/log-meal";
import { labelItemSchema } from "@/lib/connector/label";
import {
  MAX_SAVED_PORTION,
  MIN_SAVED_PORTION,
  undoSchema,
} from "@/lib/connector/logs";
import { logLabelTool, logMealTool, searchFoodsTool } from "./foods";
import { getToday } from "./get-today";
import {
  addWeighInTool,
  findSavedMealsTool,
  logRunTool,
  logSavedMealTool,
  recentLogsTool,
  undoLogTool,
} from "./logs";
import { runTool } from "./run-tool";

/** Guidance claude.ai sees when it connects (rule 5: accuracy first). */
export const SERVER_INSTRUCTIONS = `Forkcast is the user's nutrition log. It stores meals and works out every number itself from USDA entries; never invent or estimate calories or protein yourself.
Before searching USDA, try find_saved_meals: a meal the user has logged before is logged again with log_saved_meal (portion 0.5 for half, 2 for double), using the numbers it was saved with.
To log a new meal: ask as many questions as you need first (portion size, cooked or dry/raw weight, cooking fat, brand). Then search_foods for each item, pick the entry that matches how it was measured (e.g. "cooked" rice for cooked cups), convert to grams with the entry's household measures or label serving, and call log_meal. If no entry fits, say so and ask instead of guessing.
Packaged foods with a nutrition label the user shows you, and chain restaurant items with a published nutrition page, go through log_label_item with the numbers exactly as printed. Never use it for estimates or for home-cooked food.
Weigh-ins go through add_weigh_in and runs the user tells you about through log_run. To fix a mistake, find the log with recent_logs and remove it with undo_log after the user confirms.
Targets come from plain code; Forkcast never shares workout or Strava details.`;

const daySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .describe("A past day (YYYY-MM-DD, up to 7 days back). Leave out for today.");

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
      title: "Today's targets and meals",
      description:
        "The day's type, protein and calorie targets, what's been eaten, what's left, and the meals logged. Defaults to today in the user's time zone; `day` (YYYY-MM-DD) can be up to 7 days back.",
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
      runTool("get_today", ctx, (db, user) => getToday(db, user.userId, day)),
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
    "recent_logs",
    {
      title: "Recent logs",
      description:
        "Meals, weigh-ins and hand-entered runs from the last few days, newest first, each with the kind and id undo_log needs.",
      inputSchema: z.object({
        days: z.number().int().min(1).max(8).default(2),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ days }, ctx) =>
      runTool("recent_logs", ctx, (db, user) =>
        recentLogsTool(db, user.userId, days),
      ),
  );

  server.registerTool(
    "undo_log",
    {
      title: "Remove a log",
      description:
        "Deletes one meal, weigh-in or hand-entered run by its kind and id (from recent_logs or the tool that saved it). Confirm with the user first; this can't be undone.",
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
}
