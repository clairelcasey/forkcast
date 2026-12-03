import "server-only";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { logItemSchema, MAX_ITEMS } from "@/lib/connector/log-meal";
import { labelItemSchema } from "@/lib/connector/label";
import { logLabelTool, logMealTool, searchFoodsTool } from "./foods";
import { getToday } from "./get-today";
import { runTool } from "./run-tool";

/** Guidance claude.ai sees when it connects (rule 5: accuracy first). */
export const SERVER_INSTRUCTIONS = `Forkcast is the user's nutrition log. It stores meals and works out every number itself from USDA entries; never invent or estimate calories or protein yourself.
To log a meal: ask as many questions as you need first (portion size, cooked or dry/raw weight, cooking fat, brand). Then search_foods for each item, pick the entry that matches how it was measured (e.g. "cooked" rice for cooked cups), convert to grams with the entry's household measures or label serving, and call log_meal. If no entry fits, say so and ask instead of guessing.
Packaged foods with a nutrition label the user shows you, and chain restaurant items with a published nutrition page, go through log_label_item with the numbers exactly as printed. Never use it for estimates or for home-cooked food.
Targets come from plain code; Forkcast never shares workout or Strava details.`;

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
}
