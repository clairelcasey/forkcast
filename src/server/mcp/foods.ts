import "server-only";
import {
  buildItems,
  displayName,
  searchResult,
  usdaIdOf,
  type LogItemInput,
} from "@/lib/connector/log-meal";
import type { TodayView } from "@/lib/connector/today";
import { atSameTimeOn, isLoggableDate, MAX_DAYS_BACK } from "@/lib/meals/days";
import { mealTotals } from "@/lib/meals/meal-math";
import type { DbClient } from "@/lib/supabase/server";
import { localDate } from "@/lib/targets/targets";
import {
  getFoods,
  NutritionSearchError,
  rememberFoods,
  searchFoods,
  type FoodDetail,
} from "@/server/nutrition";
import { recordSavedMeal } from "@/server/saved-meals";
import { getToday } from "./get-today";
import { ToolError, type ToolAnswer } from "./run-tool";

function nutritionDown(err: unknown): never {
  if (err instanceof NutritionSearchError) {
    throw new ToolError(
      "The USDA database didn't answer. Try again in a minute.",
      "usda_unavailable",
    );
  }
  throw err;
}

/**
 * USDA entries for a query: generic foods (with household measures such as
 * "1 cup = 158 g") and branded ones. Read-only.
 */
export async function searchFoodsTool(
  query: string,
  limit: number,
): Promise<ToolAnswer> {
  const foods = await searchFoods(query, { limit }).catch(nutritionDown);
  // One more call for the generic entries' household measures.
  const generic = foods.filter((f) => f.kind !== "Branded");
  const details = generic.length
    ? await getFoods(generic.map((f) => f.providerId)).catch(() => [])
    : [];
  const portions = new Map(details.map((d) => [d.providerId, d.portions]));
  const results = foods.map((f) =>
    searchResult({ ...f, portions: portions.get(f.providerId) ?? [] }),
  );

  const text = results.length
    ? results
        .map(
          (r) =>
            `${r.food_id} ${r.name} [${r.kind}]: per ${r.nutrition_per} ${r.calories} kcal, ${r.protein_g} g protein` +
            (r.label_serving ? `; label serving ${r.label_serving}` : "") +
            (r.household_measures.length
              ? `; ${r.household_measures.join(", ")}`
              : ""),
        )
        .join("\n")
    : `No USDA entries for "${query}". Try a simpler or more generic name.`;
  return { data: { query, results }, text };
}

/**
 * Saves a meal from Claude's picks. Each entry is looked up again in USDA and
 * every number is computed here (rule 5). Becomes a saved meal like any
 * logged meal, so typing it in the app later is instant.
 */
export async function logMealTool(
  db: DbClient,
  userId: string,
  input: { description: string; items: LogItemInput[]; day?: string },
): Promise<ToolAnswer> {
  const { data: profile } = await db
    .from("profiles")
    .select("timezone")
    .eq("user_id", userId)
    .maybeSingle();
  if (!profile)
    throw new ToolError("Forkcast couldn't find your profile.", "no_profile");

  const now = new Date();
  const today = localDate(now, profile.timezone);
  if (input.day !== undefined && !isLoggableDate(input.day, today)) {
    throw new ToolError(
      `Pick a day from the last ${MAX_DAYS_BACK} days (YYYY-MM-DD). Today is ${today}.`,
      "bad_day",
    );
  }
  const date = input.day ?? today;

  const ids = input.items.map((i) => usdaIdOf(i.food_id)).filter(Boolean);
  const foods: FoodDetail[] = await getFoods(ids as string[]).catch(
    nutritionDown,
  );
  const built = buildItems(input.items, foods);
  if (!built.ok) {
    throw new ToolError(
      `Nothing was saved. ${built.problems.join(" ")}`,
      "bad_items",
    );
  }

  const totals = mealTotals(built.items);
  const description = input.description.trim();
  const { data: inserted, error } = await db
    .from("meal_logs")
    .insert({
      user_id: userId,
      logged_at: atSameTimeOn(now, date, profile.timezone).toISOString(),
      timezone: profile.timezone,
      local_date: date,
      input_text: description,
      items: built.items,
      calories: totals.calories,
      protein_g: totals.protein_g,
      source: "ai",
      via: "connector",
    })
    .select("id")
    .single();
  if (error || !inserted) throw new Error(`meal_logs insert: ${error?.code}`);

  // Like the app: every logged meal becomes (or re-uses) a saved meal.
  const savedMealId = await recordSavedMeal({
    text: description,
    items: built.items,
    ...totals,
  });
  if (savedMealId) {
    await db
      .from("meal_logs")
      .update({ saved_meal_id: savedMealId })
      .eq("id", inserted.id);
  }
  const remembered = await rememberFoods(userId, foods);
  if (remembered.error)
    console.error("foods upsert failed", remembered.error.code);

  const day = await getToday(db, userId, date);
  const dayView = day.data as TodayView;
  const lines = [
    `Saved "${description}" to ${date === today ? "today" : date}: ${totals.calories} kcal, ${totals.protein_g} g protein.`,
    ...built.items.map(
      (i) =>
        `- ${i.name}, ${i.quantity}: ${Math.round(i.calories)} kcal, ${i.protein_g} g protein (${displayName(i.food!)})`,
    ),
    "",
    day.text,
  ];
  return {
    data: {
      saved: {
        id: inserted.id,
        date,
        description,
        calories: totals.calories,
        protein_g: totals.protein_g,
        items: built.items.map((i) => ({
          name: i.name,
          quantity: i.quantity,
          amount: i.amount,
          unit: i.food?.basis.unit,
          calories: i.calories,
          protein_g: i.protein_g,
          usda_entry: i.food ? displayName(i.food) : null,
        })),
      },
      day: dayView,
    },
    text: lines.join("\n"),
  };
}
