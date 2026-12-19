// Skin patterns: which foods show up more often in the days before a
// flare-up (a pimple or breakout entry) than before clear days. Plain code
// over the user's own logs; patterns, not causes, and worded that way.
//
// A day counts once the user has started the skin log (their first entry)
// and only when meals were logged in the days before it. Days without a
// pimple or breakout entry count as clear.

import { addDays } from "@/lib/meals/days";
import { isFlare } from "./skin";

/** How many days of history the patterns look at. */
export const PATTERN_DAYS = 90;
/** Foods eaten 1 to LAG_DAYS days before a day count toward it. */
export const LAG_DAYS = 3;
export const MIN_TRACKED_DAYS = 14;
export const MIN_FLARE_DAYS = 3;
/** A food needs this many days with it, and without it, to be compared. */
export const MIN_DAYS_EACH = 4;
/** Smallest gap in flare-up rate worth listing. */
export const MIN_GAP = 0.15;
export const MAX_FOODS = 5;

export type FoodPattern = {
  food: string;
  /** Tracked days with this food in the days before. */
  days_with: number;
  flares_with: number;
  days_without: number;
  flares_without: number;
  /** Share of days with the food that had a flare-up, 0–1. */
  rate_with: number;
  rate_without: number;
};

export type SkinPatterns = {
  from: string;
  to: string;
  tracked_days: number;
  flare_days: number;
  /** Why there's nothing to compare yet, or null. */
  not_enough: string | null;
  foods: FoodPattern[];
};

/**
 * The name a food is grouped by: a USDA entry's first part ("Milk, whole,
 * 3.25%" → "milk"), else the name as typed. Lower case.
 */
export function foodKey(item: unknown): string | null {
  if (!item || typeof item !== "object" || !("name" in item)) return null;
  const name = String(item.name);
  const base = "food" in item && item.food ? name.split(",")[0] : name;
  const key = base.toLowerCase().replace(/\s+/g, " ").trim();
  return key || null;
}

/** The first day the patterns look at. */
export function patternStart(today: string, firstEntry: string | null) {
  const earliest = addDays(today, -(PATTERN_DAYS - 1));
  if (!firstEntry) return null;
  return firstEntry > earliest ? firstEntry : earliest;
}

const round2 = (x: number) => Math.round(x * 100) / 100;

export function skinPatterns(input: {
  today: string;
  /** The user's first skin entry ever, or null. */
  firstEntry: string | null;
  skin: { local_date: string; kind: string }[];
  /** Meals from LAG_DAYS days before the start, through today. */
  meals: { local_date: string; items: unknown }[];
}): SkinPatterns {
  const to = input.today;
  const from = patternStart(to, input.firstEntry);
  const empty = (not_enough: string): SkinPatterns => ({
    from: from ?? to,
    to,
    tracked_days: 0,
    flare_days: 0,
    not_enough,
    foods: [],
  });
  if (!from) return empty("Nothing in the skin log yet.");

  const foodsByDay = new Map<string, Set<string>>();
  for (const meal of input.meals) {
    const set = foodsByDay.get(meal.local_date) ?? new Set<string>();
    for (const item of Array.isArray(meal.items) ? meal.items : []) {
      const key = foodKey(item);
      if (key) set.add(key);
    }
    foodsByDay.set(meal.local_date, set);
  }
  const flareDates = new Set(
    input.skin.filter((s) => isFlare(s.kind)).map((s) => s.local_date),
  );

  const days: { flare: boolean; foods: Set<string> }[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const foods = new Set<string>();
    let logged = false;
    for (let lag = 1; lag <= LAG_DAYS; lag++) {
      const before = foodsByDay.get(addDays(d, -lag));
      if (!before) continue;
      logged = true;
      for (const f of before) foods.add(f);
    }
    if (logged) days.push({ flare: flareDates.has(d), foods });
  }

  const flareDays = days.filter((d) => d.flare).length;
  const base = { from, to, tracked_days: days.length, flare_days: flareDays };
  if (days.length < MIN_TRACKED_DAYS)
    return {
      ...base,
      not_enough: `Patterns show after ${MIN_TRACKED_DAYS} days of skin log with meals logged (${days.length} so far).`,
      foods: [],
    };
  if (flareDays < MIN_FLARE_DAYS)
    return {
      ...base,
      not_enough: `Patterns show after ${MIN_FLARE_DAYS} days with a pimple or breakout (${flareDays} so far).`,
      foods: [],
    };

  const allFoods = new Set(days.flatMap((d) => [...d.foods]));
  const foods: FoodPattern[] = [];
  for (const food of allFoods) {
    let daysWith = 0;
    let flaresWith = 0;
    for (const d of days) {
      if (!d.foods.has(food)) continue;
      daysWith++;
      if (d.flare) flaresWith++;
    }
    const daysWithout = days.length - daysWith;
    const flaresWithout = flareDays - flaresWith;
    if (daysWith < MIN_DAYS_EACH || daysWithout < MIN_DAYS_EACH) continue;
    if (flaresWith < 2) continue;
    const rateWith = flaresWith / daysWith;
    const rateWithout = flaresWithout / daysWithout;
    if (rateWith - rateWithout < MIN_GAP) continue;
    foods.push({
      food,
      days_with: daysWith,
      flares_with: flaresWith,
      days_without: daysWithout,
      flares_without: flaresWithout,
      rate_with: round2(rateWith),
      rate_without: round2(rateWithout),
    });
  }
  foods.sort(
    (a, b) =>
      b.rate_with - b.rate_without - (a.rate_with - a.rate_without) ||
      b.days_with - a.days_with ||
      a.food.localeCompare(b.food),
  );
  return { ...base, not_enough: null, foods: foods.slice(0, MAX_FOODS) };
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** One line per food, e.g. "Milk: 4 of 6 days after (67%) vs 10% otherwise". */
export function foodPatternLine(p: FoodPattern): string {
  const name = p.food.charAt(0).toUpperCase() + p.food.slice(1);
  return `${name}: flare-up on ${p.flares_with} of ${p.days_with} days after eating it (${pct(p.rate_with)}), ${pct(p.rate_without)} of other days`;
}

export function patternsText(p: SkinPatterns): string {
  const head = `Skin patterns ${p.from} to ${p.to}: ${p.tracked_days} days compared, ${p.flare_days} with a pimple or breakout. Foods count when eaten 1 to ${LAG_DAYS} days before.`;
  if (p.not_enough) return `${head}\n${p.not_enough}`;
  if (!p.foods.length)
    return `${head}\nNo food stands out yet. Days without a skin entry count as clear.`;
  return `${head}\nMore common before flare-ups (patterns in the log, not causes):\n${p.foods.map(foodPatternLine).join("\n")}`;
}
