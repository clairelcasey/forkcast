// Backfill (issue #78): meals first looked up before #46 stored their USDA
// entries without fiber, sugars, sodium, … This fills in `food.nutrients`
// from the same entry looked up again by id. Plain code, no AI; numbers come
// only from USDA (rule 5). Calories and protein never change: an entry whose
// calories or protein no longer match what was stored is left alone and
// counted, so numbers under existing logs stay as they were.

import { storedNutrients } from "./nutrients";
import type { FoodEntry } from "@/server/nutrition/types";

/** Stored and fresh entries count as the same within these. */
const CALORIE_TOLERANCE = 0.5;
const PROTEIN_TOLERANCE = 0.05;

type Obj = Record<string, unknown>;

const isObj = (x: unknown): x is Obj =>
  typeof x === "object" && x !== null && !Array.isArray(x);

/** A stored USDA entry with no extra nutrients yet: its fdcId, else null. */
function missingId(food: unknown): string | null {
  if (!isObj(food) || food.provider !== "usda") return null;
  if (food.nutrients !== undefined) return null;
  return typeof food.providerId === "string" &&
    /^\d{1,10}$/.test(food.providerId)
    ? food.providerId
    : null;
}

/**
 * USDA ids still missing nutrients in a list of items (meal items or recipe
 * ingredients: anything with a `food`).
 */
export function idsToLookUp(lists: unknown[]): string[] {
  const ids = new Set<string>();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const el of list) {
      const id = isObj(el) ? missingId(el.food) : null;
      if (id) ids.add(id);
    }
  }
  return [...ids];
}

/** The fresh entry describes the same numbers as the stored one. */
export function sameEntry(stored: Obj, fresh: FoodEntry): boolean {
  const basis = isObj(stored.basis) ? stored.basis : {};
  return (
    basis.amount === fresh.basis.amount &&
    basis.unit === fresh.basis.unit &&
    typeof stored.calories === "number" &&
    typeof stored.protein_g === "number" &&
    Math.abs(stored.calories - fresh.calories) <= CALORIE_TOLERANCE &&
    Math.abs(stored.protein_g - fresh.protein_g) <= PROTEIN_TOLERANCE
  );
}

/** What happened to the entries seen, by USDA id (an entry can repeat). */
export type FillCounts = {
  /** Items that got nutrients. */
  filled: number;
  /** USDA's calories or protein changed since the entry was saved. */
  changed: Set<string>;
  /** The entry wasn't found in USDA any more. */
  notFound: Set<string>;
  /** USDA has no extra nutrients for the entry. */
  noNumbers: Set<string>;
};

export const emptyCounts = (): FillCounts => ({
  filled: 0,
  changed: new Set(),
  notFound: new Set(),
  noNumbers: new Set(),
});

/** Adds `b` into `a`. */
export function addCounts(a: FillCounts, b: FillCounts): void {
  a.filled += b.filled;
  for (const k of ["changed", "notFound", "noNumbers"] as const) {
    for (const id of b[k]) a[k].add(id);
  }
}

/**
 * Copies of `list` with `food.nutrients` filled in from `fresh` (by fdcId).
 * Everything else is kept exactly as stored. `list` is null when nothing
 * changed.
 */
export function fillList(
  list: unknown,
  fresh: Map<string, FoodEntry>,
): { list: unknown[] | null; counts: FillCounts } {
  const counts = emptyCounts();
  if (!Array.isArray(list)) return { list: null, counts };
  let changedAny = false;
  const out = list.map((el) => {
    const id = isObj(el) ? missingId(el.food) : null;
    if (!id || !isObj(el) || !isObj(el.food)) return el;
    const entry = fresh.get(id);
    if (!entry) {
      counts.notFound.add(id);
      return el;
    }
    if (!sameEntry(el.food, entry)) {
      counts.changed.add(id);
      return el;
    }
    if (!entry.nutrients || Object.keys(entry.nutrients).length === 0) {
      counts.noNumbers.add(id);
      // Mark it checked (all unknown), so a later run skips it.
      changedAny = true;
      return { ...el, food: { ...el.food, nutrients: {} } };
    }
    counts.filled += 1;
    changedAny = true;
    return { ...el, food: { ...el.food, nutrients: entry.nutrients } };
  });
  return { list: changedAny ? out : null, counts };
}

/**
 * A meal log's items filled in, with its `nutrients` column recomputed from
 * them. Null when nothing changed.
 */
export function fillLog(
  items: unknown,
  fresh: Map<string, FoodEntry>,
): {
  update: {
    items: unknown[];
    nutrients: ReturnType<typeof storedNutrients>;
  } | null;
  counts: FillCounts;
} {
  const { list, counts } = fillList(items, fresh);
  if (!list) return { update: null, counts };
  return {
    update: {
      items: list,
      nutrients: storedNutrients(list as Parameters<typeof storedNutrients>[0]),
    },
    counts,
  };
}

export type BackfillSummary = {
  savedMeals: number;
  logs: number;
  recipes: number;
  counts: FillCounts;
  /** More ids than one run looks up; running again continues. */
  more: boolean;
};

/** One short line for the account page. */
export function summaryText(s: BackfillSummary): string {
  const parts: string[] = [];
  const n = (count: number, one: string, many: string) =>
    `${count} ${count === 1 ? one : many}`;
  if (s.savedMeals + s.logs + s.recipes === 0) {
    parts.push(
      s.more
        ? "Nothing filled in yet."
        : "Everything already has fiber numbers.",
    );
  } else {
    const what = [
      s.savedMeals ? n(s.savedMeals, "saved meal", "saved meals") : null,
      s.logs ? n(s.logs, "past log", "past logs") : null,
      s.recipes ? n(s.recipes, "recipe", "recipes") : null,
    ].filter(Boolean);
    parts.push(`Filled in ${what.join(", ")}.`);
  }
  const changed = s.counts.changed.size;
  if (changed > 0) {
    parts.push(
      `${n(changed, "food was", "foods were")} left as they were because USDA's numbers changed since. Re-estimate meals with them to update.`,
    );
  }
  if (s.more) parts.push("There's more: run it again to continue.");
  return parts.join(" ");
}
