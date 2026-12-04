// The claude.ai connector's food tools, in plain code (rule 5): Claude picks
// database entries and amounts; Forkcast looks the entries up again and
// computes every number. Claude never sends calories or protein.

import { z } from "zod";
import type { MealItem } from "@/lib/meals/item-schema";
import { macrosFor } from "@/lib/meals/meal-math";
import type { FoodDetail, FoodEntry } from "@/server/nutrition/types";

/** Same cap as the in-app parser: a single item over 3 kg is a mistake. */
export const MAX_AMOUNT = 3000;
export const MAX_ITEMS = 20;

/** "usda:171287" — the only ids log_meal accepts. */
const FOOD_ID = /^usda:(\d{1,10})$/;

export function foodId(food: FoodEntry): string {
  return `${food.provider}:${food.providerId}`;
}

/** The USDA id inside a food_id, or null when it isn't one. */
export function usdaIdOf(id: string): string | null {
  return FOOD_ID.exec(id)?.[1] ?? null;
}

export const logItemSchema = z.object({
  food_id: z
    .string()
    .regex(FOOD_ID)
    .describe("An id from search_foods, e.g. usda:171287."),
  amount: z
    .number()
    .positive()
    .max(MAX_AMOUNT)
    .describe(
      "How much was eaten, in grams (or ml for drinks listed per 100 ml).",
    ),
  unit: z.enum(["g", "ml"]).describe("Must match the entry's unit."),
  name: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .optional()
    .describe('Short display name, e.g. "Scrambled eggs".'),
  quantity: z
    .string()
    .trim()
    .max(60)
    .optional()
    .describe('What the user said, e.g. "2 large" or "1 cup".'),
});

export type LogItemInput = z.infer<typeof logItemSchema>;

export type BuildResult =
  { ok: true; items: MealItem[] } | { ok: false; problems: string[] };

/**
 * Meal items from Claude's picks and the entries Forkcast just looked up.
 * Every number comes from the entry × amount.
 */
export function buildItems(
  inputs: LogItemInput[],
  foods: FoodDetail[],
): BuildResult {
  const byId = new Map(foods.map((f) => [foodId(f), f]));
  const problems: string[] = [];
  const items: MealItem[] = [];
  for (const input of inputs) {
    const food = byId.get(input.food_id);
    if (!food) {
      problems.push(
        `${input.food_id} isn't in the database. Search again with search_foods.`,
      );
      continue;
    }
    if (food.basis.unit !== input.unit) {
      problems.push(
        `${input.food_id} (${food.name}) is measured in ${food.basis.unit}, not ${input.unit}.`,
      );
      continue;
    }
    items.push({
      name: input.name ?? displayName(food),
      quantity: input.quantity ?? `${round1(input.amount)} ${input.unit}`,
      ...macrosFor(food, input.amount),
      portion: 1,
      confidence: null,
      food: storedEntry(food),
      amount: round1(input.amount),
    });
  }
  return problems.length ? { ok: false, problems } : { ok: true, items };
}

export function displayName(food: FoodEntry): string {
  return food.brand ? `${food.name} (${food.brand})` : food.name;
}

/** The entry as stored on a meal item (household measures aren't kept). */
export function storedEntry(food: FoodDetail): FoodEntry {
  return {
    provider: food.provider,
    providerId: food.providerId,
    name: food.name,
    brand: food.brand,
    basis: food.basis,
    calories: food.calories,
    protein_g: food.protein_g,
    carbs_g: food.carbs_g,
    fat_g: food.fat_g,
    ...(food.nutrients ? { nutrients: food.nutrients } : {}),
    serving: food.serving,
    kind: food.kind,
  };
}

/** What search_foods shows Claude for one entry. */
export function searchResult(
  food: FoodEntry & { portions?: FoodDetail["portions"] },
) {
  return {
    food_id: foodId(food),
    name: displayName(food),
    kind: food.kind,
    unit: food.basis.unit,
    /** The numbers below are per this amount. */
    nutrition_per: `${food.basis.amount} ${food.basis.unit}`,
    calories: food.calories,
    protein_g: food.protein_g,
    carbs_g: food.carbs_g,
    fat_g: food.fat_g,
    ...food.nutrients,
    label_serving: food.serving
      ? `${food.serving.amount} ${food.serving.unit}${food.serving.label ? ` (${food.serving.label})` : ""}`
      : null,
    household_measures: (food.portions ?? []).map(
      (p) => `${p.label} = ${p.grams} g`,
    ),
  };
}

const round1 = (x: number) => Math.round(x * 10) / 10;
