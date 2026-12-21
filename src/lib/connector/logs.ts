// The claude.ai connector's saved-meal, weigh-in, workout and undo tools, in
// plain code. Saved meals keep the numbers they were saved with (rule 5);
// workouts are shown only by kind ("Run entered by hand"), never with
// distances, notes or Strava data (rule 3).

import { z } from "zod";
import type { MealItem } from "@/lib/meals/item-schema";
import { itemMacros } from "@/lib/meals/meal-math";
import { addDays } from "@/lib/meals/days";
import { mealName } from "@/lib/meals/meal-name";
import { skinText } from "@/lib/skin/skin";
import { kgToLb, lbToKg } from "@/lib/weight/trend";
import { isManualSessionType, SESSION_RECENT } from "@/lib/workouts/manual";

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

export const LOG_KINDS = [
  "meal",
  "weigh_in",
  "run",
  "pilates",
  "strength",
  "skin",
] as const;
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
  source?: string;
}): RecentEntry {
  return {
    kind: "meal",
    id: m.id,
    date: m.local_date,
    at: m.logged_at,
    what: `${mealName(m)}: ${Math.round(Number(m.calories))} kcal, ${Number(m.protein_g)} g protein${m.source === "estimate" ? " (Claude's estimate)" : ""}`,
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

/**
 * A run, Pilates or strength session typed in by hand. Only its kind: no
 * distance, effort or note (rule 3).
 */
export function recentWorkout(r: {
  id: string;
  local_date: string;
  started_at: string;
  type: string;
  via?: string;
}): RecentEntry {
  const session = isManualSessionType(r.type) ? r.type : null;
  return {
    kind: session ?? "run",
    id: r.id,
    date: r.local_date,
    at: r.started_at,
    what: session ? SESSION_RECENT[session] : "Run entered by hand",
    from_claude: r.via === "connector",
  };
}

/** A skin log entry (pimple, breakout or note). */
export function recentSkin(s: {
  id: string;
  local_date: string;
  logged_at: string;
  kind: string;
  count: number | null;
  areas: string[];
  note: string | null;
  via?: string;
}): RecentEntry {
  return {
    kind: "skin",
    id: s.id,
    date: s.local_date,
    at: s.logged_at,
    what: `Skin: ${skinText(s)}`,
    from_claude: s.via === "connector",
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

// ---------------------------------------------------------------------------
// History ranges (issue #84)

/** Longest range one recent_logs call covers. */
export const MAX_RECENT_DAYS = 92;
/** Most rows of each kind per answer; more means paging back with `to`. */
export const RECENT_LIMITS = {
  meals: 150,
  weighIns: 60,
  /** Hand-entered runs, Pilates and strength sessions. */
  workouts: 90,
  skin: 100,
} as const;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isRealDate = (d: string) =>
  DATE.test(d) &&
  !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) &&
  addDays(d, 0) === d;

const daysBetween = (from: string, to: string) =>
  Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      86_400_000,
  );

export type LogRange = { from: string; to: string };

/**
 * The days one recent_logs call covers: `from`–`to` when given, else the
 * last `days` days up to `to` (default today). Refuses future days, reversed
 * ranges and ranges over MAX_RECENT_DAYS.
 */
export function logRange(
  today: string,
  input: { days?: number; from?: string; to?: string },
): { ok: true; range: LogRange } | { ok: false; error: string } {
  const to = input.to ?? today;
  if (!isRealDate(to)) return { ok: false, error: `"${to}" isn't a date.` };
  if (to > today)
    return { ok: false, error: `${to} is in the future; today is ${today}.` };
  const from = input.from ?? addDays(to, -((input.days ?? 2) - 1));
  if (!isRealDate(from)) return { ok: false, error: `"${from}" isn't a date.` };
  if (from > to)
    return { ok: false, error: `from (${from}) is after to (${to}).` };
  if (daysBetween(from, to) + 1 > MAX_RECENT_DAYS)
    return {
      ok: false,
      error: `That's more than ${MAX_RECENT_DAYS} days. Ask for a shorter range.`,
    };
  return { ok: true, range: { from, to } };
}

/**
 * Keeps whole days only. `cuts` are the dates of the first row each query
 * left out (null when it returned everything); every entry on or before the
 * latest cut goes, and `more_before` is the `to` for the next page. A single
 * day over the limits is kept as it is.
 */
export function wholeDays(
  entries: RecentEntry[],
  cuts: (string | null)[],
): { entries: RecentEntry[]; more_before: string | null } {
  const cut = cuts.reduce<string | null>(
    (latest, c) => (c !== null && (latest === null || c > latest) ? c : latest),
    null,
  );
  if (cut === null) return { entries, more_before: null };
  const kept = entries.filter((e) => e.date > cut);
  if (kept.length > 0) return { entries: kept, more_before: cut };
  return { entries, more_before: addDays(cut, -1) };
}

/** The answer's text: the range, first log, entries and how to page back. */
export function historyText(a: {
  range: LogRange;
  today: string;
  entries: RecentEntry[];
  first_meal_logged: string | null;
  more_before: string | null;
}): string {
  const span =
    a.range.from === a.range.to
      ? a.range.from
      : `${a.range.from} to ${a.range.to}`;
  const head = [
    `Logs for ${span}, newest first.`,
    a.first_meal_logged
      ? `First meal ever logged: ${a.first_meal_logged}.`
      : "No meals logged yet.",
  ].join(" ");
  const body =
    a.entries.length === 0
      ? "Nothing logged in this range."
      : recentText(a.entries, 1);
  const more = a.more_before
    ? `Not everything fit. For earlier logs in this range, call recent_logs again with to=${a.more_before}${a.range.from < a.more_before ? ` and from=${a.range.from}` : ""}.`
    : null;
  return [head, body, more].filter(Boolean).join("\n");
}
