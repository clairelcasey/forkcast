// The claude.ai connector's saved-meal, weigh-in, run and undo tools, in
// plain code. Saved meals keep the numbers they were saved with (rule 5);
// workouts are shown only as "a run you entered", never with distances or
// Strava data (rule 3).

import { z } from "zod";
import type { MealItem } from "@/lib/meals/item-schema";
import { itemMacros } from "@/lib/meals/meal-math";
import { mealName } from "@/lib/meals/meal-name";
import { kgToLb, lbToKg } from "@/lib/weight/trend";

/** Share of a saved meal eaten: ¼ to 4 helpings. */
export const MIN_SAVED_PORTION = 0.25;
export const MAX_SAVED_PORTION = 4;

/** Item portions allowed by the meal item schema. */
const ITEM_PORTION = { min: 0.1, max: 10 } as const;

const round2 = (x: number) => Math.round(x * 100) / 100;

/**
 * A saved meal's items for `portion` helpings (0.5 = half). Each item keeps
 * its stored numbers; only its portion changes. Null when an item would leave
 * the allowed range.
 */
export function scaleSavedItems(
  items: MealItem[],
  portion: number,
): MealItem[] | null {
  if (!(portion >= MIN_SAVED_PORTION && portion <= MAX_SAVED_PORTION))
    return null;
  const scaled = items.map((i) => ({
    ...i,
    portion: round2(i.portion * portion),
  }));
  return scaled.every(
    (i) => i.portion >= ITEM_PORTION.min && i.portion <= ITEM_PORTION.max,
  )
    ? scaled
    : null;
}

export type SavedMealResult = {
  saved_meal_id: string;
  name: string;
  nickname: string | null;
  calories: number;
  protein_g: number;
  times_logged: number;
  items: {
    name: string;
    quantity: string;
    calories: number;
    protein_g: number;
  }[];
};

export function savedMealResult(meal: {
  id: string;
  name: string;
  nickname: string | null;
  items: MealItem[];
  calories: number;
  protein_g: number;
  useCount: number;
}): SavedMealResult {
  return {
    saved_meal_id: meal.id,
    name: meal.name,
    nickname: meal.nickname,
    calories: meal.calories,
    protein_g: meal.protein_g,
    times_logged: meal.useCount,
    items: meal.items.map((i) => ({
      name: i.name,
      quantity: i.portion === 1 ? i.quantity : `${i.portion} × ${i.quantity}`,
      ...itemMacros(i),
    })),
  };
}

export function savedMealLine(m: SavedMealResult): string {
  const nick = m.nickname ? ` (nickname "${m.nickname}")` : "";
  return `${m.saved_meal_id} ${m.name}${nick}: ${m.calories} kcal, ${m.protein_g} g protein; ${m.items.map((i) => `${i.name} ${i.quantity}`).join(", ")}`;
}

// Weigh-ins, in the user's units.

export type WeightUnit = "lb" | "kg";

export const weightUnit = (units: string): WeightUnit =>
  units === "metric" ? "kg" : "lb";

/** Kilograms for a weight in the user's unit, or null if implausible. */
export function weighInKg(value: number, unit: WeightUnit): number | null {
  if (!(value > 0)) return null;
  const kg = unit === "kg" ? value : lbToKg(value);
  if (kg < 20 || kg > 400) return null;
  return round2(kg);
}

export const shownWeight = (kg: number, unit: WeightUnit) =>
  `${(unit === "kg" ? kg : kgToLb(kg)).toFixed(1)} ${unit}`;

// Recent logs and undo.

export const LOG_KINDS = ["meal", "weigh_in", "run"] as const;
export type LogKind = (typeof LOG_KINDS)[number];

export const undoSchema = z.object({
  kind: z.enum(LOG_KINDS),
  id: z
    .uuid()
    .describe("The id from recent_logs or from the tool that saved it."),
});

export type RecentEntry = {
  kind: LogKind;
  id: string;
  date: string;
  at: string;
  /** What was logged, without workout details (rule 3). */
  what: string;
  from_claude: boolean;
};

export function recentMeal(m: {
  id: string;
  local_date: string;
  logged_at: string;
  input_text: string | null;
  items: unknown;
  calories: number;
  protein_g: number;
  via: string;
}): RecentEntry {
  return {
    kind: "meal",
    id: m.id,
    date: m.local_date,
    at: m.logged_at,
    what: `${mealName(m)}: ${Math.round(Number(m.calories))} kcal, ${Number(m.protein_g)} g protein`,
    from_claude: m.via === "connector",
  };
}

export function recentWeighIn(
  w: { id: string; measured_at: string; weight_kg: number },
  unit: WeightUnit,
  date: string,
): RecentEntry {
  return {
    kind: "weigh_in",
    id: w.id,
    date,
    at: w.measured_at,
    what: `Weigh-in: ${shownWeight(Number(w.weight_kg), unit)}`,
    from_claude: false,
  };
}

/** A run typed in by hand. No distance or effort (rule 3). */
export function recentRun(r: {
  id: string;
  local_date: string;
  started_at: string;
}): RecentEntry {
  return {
    kind: "run",
    id: r.id,
    date: r.local_date,
    at: r.started_at,
    what: "Run entered by hand",
    from_claude: false,
  };
}

/** Newest first. */
export function sortRecent(entries: RecentEntry[]): RecentEntry[] {
  return [...entries].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

export function recentText(entries: RecentEntry[], days: number): string {
  if (entries.length === 0)
    return `Nothing logged in the last ${days === 1 ? "day" : `${days} days`}.`;
  return entries
    .map(
      (e) =>
        `${e.date} ${e.kind} ${e.id}: ${e.what}${e.from_claude ? " (from Claude)" : ""}`,
    )
    .join("\n");
}
