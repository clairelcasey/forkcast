import "server-only";
import {
  addCounts,
  emptyCounts,
  fillList,
  fillLog,
  idsToLookUp,
  type BackfillSummary,
} from "@/lib/meals/backfill";
import { createClient } from "@/lib/supabase/server";
import { getFoods, type FoodEntry } from "@/server/nutrition";
import { MAX_IDS_PER_LOOKUP } from "@/server/nutrition/usda";

/** USDA lookups per run (10 requests); running again continues. */
const MAX_IDS_PER_RUN = 200;
const PAGE = 1000;
/** Row updates sent at once. */
const UPDATE_BATCH = 10;

async function readAll<T>(
  page: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: { code: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(`backfill read failed: ${error.code}`);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
}

async function inBatches<T>(items: T[], run: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += UPDATE_BATCH) {
    await Promise.all(items.slice(i, i + UPDATE_BATCH).map(run));
  }
}

/**
 * Fills in fiber and the other #46 nutrients on the user's saved meals,
 * recipes and past logs whose USDA entries were stored without them (issue
 * #78). Each entry is looked up again by id; only `nutrients` is added, and
 * an entry whose calories or protein changed is left alone. Runs as the user
 * under RLS (no service role); safe to run again.
 */
export async function backfillNutrients(
  userId: string,
): Promise<BackfillSummary> {
  const supabase = await createClient();
  const [meals, recipes, logs] = await Promise.all([
    readAll((from, to) =>
      supabase
        .from("saved_meals")
        .select("id, items")
        .eq("user_id", userId)
        .order("id")
        .range(from, to),
    ),
    readAll((from, to) =>
      supabase
        .from("recipes")
        .select("id, ingredients")
        .eq("user_id", userId)
        .order("id")
        .range(from, to),
    ),
    readAll((from, to) =>
      supabase
        .from("meal_logs")
        .select("id, items")
        .eq("user_id", userId)
        .order("id")
        .range(from, to),
    ),
  ]);

  const allIds = idsToLookUp([
    ...meals.map((m) => m.items),
    ...recipes.map((r) => r.ingredients),
    ...logs.map((l) => l.items),
  ]);
  const ids = allIds.slice(0, MAX_IDS_PER_RUN);
  const fresh = new Map<string, FoodEntry>();
  for (let i = 0; i < ids.length; i += MAX_IDS_PER_LOOKUP) {
    const found = await getFoods(ids.slice(i, i + MAX_IDS_PER_LOOKUP));
    for (const f of found) fresh.set(f.providerId, f);
  }
  // Ids past this run's limit aren't looked up, so they aren't "not found".
  const lookedUp = new Set(ids);
  const counts = emptyCounts();
  const keep = (c: ReturnType<typeof emptyCounts>) => {
    for (const id of [...c.notFound]) {
      if (!lookedUp.has(id)) c.notFound.delete(id);
    }
    addCounts(counts, c);
  };

  const mealUpdates = meals.flatMap((m) => {
    const r = fillList(m.items, fresh);
    keep(r.counts);
    return r.list
      ? [{ id: m.id, items: r.list, filled: r.counts.filled > 0 }]
      : [];
  });
  const recipeUpdates = recipes.flatMap((row) => {
    const r = fillList(row.ingredients, fresh);
    keep(r.counts);
    return r.list
      ? [{ id: row.id, ingredients: r.list, filled: r.counts.filled > 0 }]
      : [];
  });
  const logUpdates = logs.flatMap((l) => {
    const r = fillLog(l.items, fresh);
    keep(r.counts);
    return r.update
      ? [{ id: l.id, ...r.update, filled: r.counts.filled > 0 }]
      : [];
  });

  const check = (what: string, error: { code: string } | null) => {
    if (error) throw new Error(`backfill ${what} update failed: ${error.code}`);
  };
  await inBatches(mealUpdates, async (u) => {
    const { error } = await supabase
      .from("saved_meals")
      .update({ items: u.items as never })
      .eq("id", u.id)
      .eq("user_id", userId);
    check("saved_meals", error);
  });
  await inBatches(recipeUpdates, async (u) => {
    const { error } = await supabase
      .from("recipes")
      .update({ ingredients: u.ingredients as never })
      .eq("id", u.id)
      .eq("user_id", userId);
    check("recipes", error);
  });
  await inBatches(logUpdates, async (u) => {
    const { error } = await supabase
      .from("meal_logs")
      .update({ items: u.items as never, nutrients: u.nutrients })
      .eq("id", u.id)
      .eq("user_id", userId);
    check("meal_logs", error);
  });

  // Rows count as filled only when an item got numbers (not just "checked").
  return {
    savedMeals: mealUpdates.filter((u) => u.filled).length,
    recipes: recipeUpdates.filter((u) => u.filled).length,
    logs: logUpdates.filter((u) => u.filled).length,
    counts,
    more: allIds.length > ids.length,
  };
}
