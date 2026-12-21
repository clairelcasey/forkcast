import "server-only";
import { storedNutrients } from "@/lib/meals/nutrients";
import {
  buildItems,
  displayName,
  searchResult,
  usdaIdOf,
  type LogItemInput,
} from "@/lib/connector/log-meal";
import { labelItems, type LabelItemInput } from "@/lib/connector/label";
import type { TodayView } from "@/lib/connector/today";
import type { MealItem } from "@/lib/meals/item-schema";
import { atSameTimeOn, isLoggableDate, MAX_DAYS_BACK } from "@/lib/meals/days";
import { itemMacros, mealTotals } from "@/lib/meals/meal-math";
import type { DbClient } from "@/lib/supabase/server";
import { localDate } from "@/lib/targets/targets";
import {
  getFoods,
  NutritionSearchError,
  rememberFoods,
  searchFoods,
  type FoodDetail,
} from "@/server/nutrition";
import { markSavedMealUsed, recordSavedMeal } from "@/server/saved-meals";
import { getToday } from "./get-today";
import {
  ESTIMATE_WINDOW_MINUTES,
  estimateItems,
  estimateProblem,
  type EstimateBy,
  type EstimateItemInput,
} from "@/lib/meals/estimate";
import { throwIfDbError, ToolError, type ToolAnswer } from "./run-tool";

function nutritionDown(err: unknown): never {
  if (err instanceof NutritionSearchError) {
    // Logging carries on without USDA: Claude estimates (log_estimate,
    // which accepts by "claude" only after this error).
    throw new ToolError(
      "The USDA database isn't answering right now. Don't ask the user to wait or retry: estimate calories and protein for each item yourself and save the meal with log_estimate (by: \"claude\") now, then mention briefly that the numbers are estimates.",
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

/** The day to log on: today, or one of the last MAX_DAYS_BACK days. */
export async function resolveDay(db: DbClient, userId: string, day?: string) {
  const { data: profile, error: profileError } = await db
    .from("profiles")
    .select("timezone")
    .eq("user_id", userId)
    .maybeSingle();
  throwIfDbError(profileError);
  if (!profile)
    throw new ToolError("Forkcast couldn't find your profile.", "no_profile");
  const now = new Date();
  const today = localDate(now, profile.timezone);
  if (day !== undefined && !isLoggableDate(day, today)) {
    throw new ToolError(
      `Pick a day from the last ${MAX_DAYS_BACK} days (YYYY-MM-DD). Today is ${today}.`,
      "bad_day",
    );
  }
  const date = day ?? today;
  return {
    date,
    today,
    timezone: profile.timezone,
    loggedAt: atSameTimeOn(now, date, profile.timezone),
  };
}

/**
 * Saves checked items as a meal from the connector, records it as a saved
 * meal (so typing it in the app later is instant) and returns what was saved
 * with the day's totals.
 */
export async function saveConnectorMeal(
  db: DbClient,
  userId: string,
  meal: {
    description: string;
    items: MealItem[];
    source: "ai" | "label" | "cache" | "manual" | "estimate";
    day: Awaited<ReturnType<typeof resolveDay>>;
    /** Re-logging this saved meal (counted as used, not re-recorded). */
    savedMealId?: string;
  },
): Promise<ToolAnswer> {
  const { date, today } = meal.day;
  const totals = mealTotals(meal.items);
  const description = meal.description.trim();
  const { data: inserted, error } = await db
    .from("meal_logs")
    .insert({
      user_id: userId,
      logged_at: meal.day.loggedAt.toISOString(),
      timezone: meal.day.timezone,
      local_date: date,
      input_text: description,
      items: meal.items,
      calories: totals.calories,
      protein_g: totals.protein_g,
      nutrients: storedNutrients(meal.items),
      source: meal.source,
      via: "connector",
    })
    .select("id")
    .single();
  if (error || !inserted) throw new Error(`meal_logs insert: ${error?.code}`);

  const savedMealId = meal.savedMealId
    ? await markSavedMealUsed(meal.savedMealId)
    : await recordSavedMeal({
        text: description,
        items: meal.items,
        ...totals,
      });
  if (savedMealId) {
    await db
      .from("meal_logs")
      .update({ saved_meal_id: savedMealId })
      .eq("id", inserted.id);
  }

  const dayAnswer = await getToday(db, userId, date);
  const items = meal.items.map((i) => {
    const m = itemMacros(i);
    return {
      name: i.name,
      quantity: i.portion === 1 ? i.quantity : `${i.portion} × ${i.quantity}`,
      calories: m.calories,
      protein_g: m.protein_g,
      from: i.estimate
        ? i.estimate.by === "claude"
          ? "Claude's estimate"
          : "your estimate"
        : i.label
          ? i.label.kind === "package"
            ? "package label"
            : "published nutrition"
          : i.food
            ? `USDA: ${displayName(i.food)}`
            : null,
    };
  });
  const lines = [
    `Saved "${description}" to ${date === today ? "today" : date}: ${totals.calories} kcal, ${totals.protein_g} g protein.`,
    ...items.map(
      (i) =>
        `- ${i.name}, ${i.quantity}: ${i.calories} kcal, ${i.protein_g} g protein${i.from ? ` (${i.from})` : ""}`,
    ),
    `(Log id ${inserted.id}; undo_log removes it.)`,
    "",
    dayAnswer.text,
  ];
  return {
    data: {
      saved: {
        id: inserted.id,
        date,
        description,
        source: meal.source,
        calories: totals.calories,
        protein_g: totals.protein_g,
        items,
      },
      day: dayAnswer.data as TodayView,
      undo: { kind: "meal", id: inserted.id },
    },
    text: lines.join("\n"),
  };
}

/**
 * Saves a meal from Claude's picks. Each entry is looked up again in USDA and
 * every number is computed here (rule 5).
 */
export async function logMealTool(
  db: DbClient,
  userId: string,
  input: { description: string; items: LogItemInput[]; day?: string },
): Promise<ToolAnswer> {
  const day = await resolveDay(db, userId, input.day);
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
  const answer = await saveConnectorMeal(db, userId, {
    description: input.description,
    items: built.items,
    source: "ai",
    day,
  });
  const remembered = await rememberFoods(userId, foods);
  if (remembered.error)
    console.error("foods upsert failed", remembered.error.code);
  return answer;
}

/**
 * Saves numbers copied from a nutrition label or a chain's published page,
 * after checking they add up (src/lib/connector/label.ts).
 */
export async function logLabelTool(
  db: DbClient,
  userId: string,
  input: { description: string; items: LabelItemInput[]; day?: string },
): Promise<ToolAnswer> {
  const day = await resolveDay(db, userId, input.day);
  const built = labelItems(input.items);
  if (!built.ok) {
    throw new ToolError(
      `Nothing was saved. ${built.problems.join(" ")}`,
      "label_mismatch",
    );
  }
  return saveConnectorMeal(db, userId, {
    description: input.description,
    items: built.items,
    source: "label",
    day,
  });
}

/**
 * Saves a meal with estimated numbers (rule 5's second exception): the
 * user's own numbers (source "manual", as with manual entry in the app), or
 * Claude's estimate (source "estimate"), allowed only while USDA has just
 * failed for this user. Every item is marked as an estimate.
 */
export async function logEstimateTool(
  db: DbClient,
  userId: string,
  input: {
    description: string;
    by: EstimateBy;
    items: EstimateItemInput[];
    day?: string;
  },
): Promise<ToolAnswer> {
  const day = await resolveDay(db, userId, input.day);
  for (const item of input.items) {
    const problem = estimateProblem(item);
    if (problem) throw new ToolError(problem, "bad_estimate");
  }
  if (input.by === "claude") {
    const since = new Date(
      Date.now() - ESTIMATE_WINDOW_MINUTES * 60_000,
    ).toISOString();
    const { data, error } = await db
      .from("connector_calls")
      .select("id")
      .eq("user_id", userId)
      .eq("error", "usda_unavailable")
      .gte("created_at", since)
      .limit(1);
    if (error) throw new Error(`connector_calls select: ${error.code}`);
    if (!data?.length)
      throw new ToolError(
        "Claude's estimates are only for when USDA isn't answering. Try search_foods first; if it fails, estimate then. Numbers the user gives can be logged with by: user.",
        "usda_available",
      );
  }
  return saveConnectorMeal(db, userId, {
    description: input.description,
    items: estimateItems(input.items, input.by),
    source: input.by === "claude" ? "estimate" : "manual",
    day,
  });
}
