// Estimated meals: numbers that weren't looked up in the nutrition database.
// Rule 5's second exception: the user's own numbers (as with manual entry),
// or Claude's estimate while USDA isn't answering. Plain code: checks that
// keep an estimate plausible, and the meal items it becomes (each marked).

import { z } from "zod";
import type { MealItem } from "./item-schema";

export const ESTIMATE_BY = ["user", "claude"] as const;
export type EstimateBy = (typeof ESTIMATE_BY)[number];

/** How long after USDA failed Claude may estimate instead (connector). */
export const ESTIMATE_WINDOW_MINUTES = 30;

export const estimateItemSchema = z.object({
  name: z.string().trim().min(1).max(120),
  quantity: z
    .string()
    .trim()
    .max(60)
    .describe('What was eaten, e.g. "1 bowl" or "2 tacos".'),
  calories: z.number().min(0).max(3000),
  protein_g: z.number().min(0).max(300),
  fiber_g: z.number().min(0).max(100).optional(),
});

export type EstimateItemInput = z.infer<typeof estimateItemSchema>;

/** A reason the estimate can't be right, or null. */
export function estimateProblem(item: EstimateItemInput): string | null {
  // Protein alone has 4 kcal a gram (10 kcal of room for rounding).
  if (item.protein_g * 4 > item.calories + 10)
    return `${item.name}: ${item.protein_g} g protein is more than ${item.calories} kcal allows.`;
  if (item.fiber_g !== undefined && item.fiber_g * 2 > item.calories + 10)
    return `${item.name}: ${item.fiber_g} g fiber doesn't fit ${item.calories} kcal.`;
  return null;
}

const round1 = (x: number) => Math.round(x * 10) / 10;

/** Meal items for checked estimates, each marked as an estimate. */
export function estimateItems(
  items: EstimateItemInput[],
  by: EstimateBy,
): MealItem[] {
  return items.map((i) => ({
    name: i.name,
    quantity: i.quantity,
    calories: Math.round(i.calories),
    protein_g: round1(i.protein_g),
    portion: 1,
    confidence: null,
    ...(i.fiber_g !== undefined
      ? { nutrients: { fiber_g: round1(i.fiber_g) } }
      : {}),
    estimate: { by },
  }));
}

/** True when any item is an estimate. */
export const hasEstimate = (items: unknown): boolean =>
  Array.isArray(items) &&
  items.some(
    (i) => i && typeof i === "object" && "estimate" in i && i.estimate,
  );
