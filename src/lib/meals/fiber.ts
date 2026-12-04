// Fiber goal and tracking (issue #38). Plain code: fiber comes from the
// nutrition-database entry × amount, a printed label, or a number typed in by
// hand, and is stored with each meal in meal_logs.nutrients (issue #46).
// The goal is the same every day (no day type, no Strava).

import { itemNutrients, mealNutrients, type NutrientKey } from "./nutrients";

type ItemLike = Parameters<typeof itemNutrients>[0];

export const DEFAULT_FIBER_TARGET_G = 28;
export const MIN_FIBER_TARGET_G = 5;
export const MAX_FIBER_TARGET_G = 100;

/** One meal's fiber, read from meal_logs.nutrients. */
export type MealFiber = {
  /** Grams known for the meal; null when no item had a number. */
  g: number | null;
  /** Every item had a number (so `g` is the whole amount). */
  complete: boolean;
};

const round1 = (x: number) => Math.round(x * 10) / 10;

/**
 * Fiber from a stored `{totals, partial}` value. Anything else (meals logged
 * before #46, typed meals without a fiber number) reads as unknown.
 */
export function mealFiber(nutrients: unknown): MealFiber {
  if (!nutrients || typeof nutrients !== "object") {
    return { g: null, complete: false };
  }
  const { totals, partial } = nutrients as {
    totals?: Record<string, unknown>;
    partial?: unknown;
  };
  const g = totals?.fiber_g;
  if (typeof g !== "number" || !Number.isFinite(g) || g < 0) {
    return { g: null, complete: false };
  }
  const isPartial =
    Array.isArray(partial) && partial.includes("fiber_g" satisfies NutrientKey);
  return { g: round1(g), complete: !isPartial };
}

/** Fiber in a meal's items (portions included), before it's saved. */
export function itemsFiber(items: ItemLike[]): MealFiber {
  const t = mealNutrients(items).fiber_g;
  return t
    ? { g: t.value, complete: !t.partial }
    : { g: null, complete: false };
}

/** One item's fiber, portion included; undefined when it has no number. */
export const itemFiber = (item: ItemLike): number | undefined =>
  itemNutrients(item).fiber_g;

export type DayFiber = {
  /** Sum of the known numbers (a lower bound when `incomplete` > 0). */
  eaten: number;
  /** Meals with no fiber number, or numbers for only some items. */
  incomplete: number;
};

export function dayFiber(meals: { nutrients: unknown }[]): DayFiber {
  let eaten = 0;
  let incomplete = 0;
  for (const m of meals) {
    const f = mealFiber(m.nutrients);
    eaten += f.g ?? 0;
    if (!f.complete) incomplete += 1;
  }
  return { eaten: round1(eaten), incomplete };
}

/** Share of the goal reached, 0–1 (for the progress bar). */
export function fiberProgress(eaten: number, target: number): number {
  if (target <= 0) return 1;
  return Math.min(Math.max(eaten / target, 0), 1);
}

/** "9g fiber", "9+g fiber" (some items without a number), or null if unknown. */
export function fiberLabel(f: MealFiber): string | null {
  if (f.g === null) return null;
  return `${Math.round(f.g)}${f.complete ? "" : "+"}g fiber`;
}

/** "1 meal without a fiber number", "2 meals without full fiber numbers". */
export function incompleteNote(incomplete: number): string | null {
  if (incomplete === 0) return null;
  return incomplete === 1
    ? "1 meal without full fiber numbers"
    : `${incomplete} meals without full fiber numbers`;
}

/** A goal typed on the account page; null when it's out of range. */
export function parseFiberTarget(value: unknown): number | null {
  const n = typeof value === "string" ? Number(value.trim()) : Number(value);
  if (!Number.isFinite(n)) return null;
  const g = Math.round(n);
  return g >= MIN_FIBER_TARGET_G && g <= MAX_FIBER_TARGET_G ? g : null;
}
