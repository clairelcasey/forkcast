import "server-only";
import {
  recentMeal,
  recentRun,
  recentText,
  recentWeighIn,
  savedMealLine,
  savedMealResult,
  scaleSavedItems,
  shownWeight,
  sortRecent,
  weighInKg,
  weightUnit,
  MAX_SAVED_PORTION,
  MIN_SAVED_PORTION,
  type LogKind,
} from "@/lib/connector/logs";
import { mealItemsSchema } from "@/lib/meals/item-schema";
import { addDays } from "@/lib/meals/days";
import type { DbClient } from "@/lib/supabase/server";
import { localDate } from "@/lib/targets/targets";
import { parseDistance, runCaloriesEstimate } from "@/lib/targets/manual-run";
import { searchSavedMeals, suggestedSavedMeals } from "@/server/saved-meals";
import { resolveDay, saveConnectorMeal } from "./foods";
import { getToday } from "./get-today";
import { ToolError, type ToolAnswer } from "./run-tool";

async function profileOf(db: DbClient, userId: string) {
  const { data } = await db
    .from("profiles")
    .select("timezone, units")
    .eq("user_id", userId)
    .maybeSingle();
  if (!data)
    throw new ToolError("Forkcast couldn't find your profile.", "no_profile");
  return data;
}

/**
 * Saved meals matching a name or nickname (fuzzy, pg_trgm), or without a
 * query the ones usually eaten around now.
 */
export async function findSavedMealsTool(
  db: DbClient,
  userId: string,
  query: string | undefined,
  limit: number,
): Promise<ToolAnswer> {
  const meals = query
    ? await searchSavedMeals(query, { limit })
    : await suggestedSavedMeals(
        userId,
        (await profileOf(db, userId)).timezone,
        limit,
      );
  const results = meals.map(savedMealResult);
  const text = results.length
    ? results.map(savedMealLine).join("\n")
    : query
      ? `No saved meals like "${query}". Use search_foods and log_meal instead.`
      : "No saved meals yet.";
  return { data: { query: query ?? null, results }, text };
}

/** Logs a saved meal again, with the numbers it was saved with. */
export async function logSavedMealTool(
  db: DbClient,
  userId: string,
  input: { saved_meal_id: string; portion: number; day?: string },
): Promise<ToolAnswer> {
  const day = await resolveDay(db, userId, input.day);
  const { data: row } = await db
    .from("saved_meals")
    .select("id, name, items")
    .eq("user_id", userId)
    .eq("id", input.saved_meal_id)
    .is("superseded_by", null)
    .eq("archived", false)
    .maybeSingle();
  const items = row ? mealItemsSchema.safeParse(row.items) : null;
  if (!row || !items?.success) {
    throw new ToolError(
      "That saved meal isn't available. Look it up again with find_saved_meals.",
      "no_saved_meal",
    );
  }
  const scaled = scaleSavedItems(items.data, input.portion);
  if (!scaled) {
    throw new ToolError(
      `Portion must be between ${MIN_SAVED_PORTION} and ${MAX_SAVED_PORTION} helpings.`,
      "bad_portion",
    );
  }
  const description =
    input.portion === 1 ? row.name : `${row.name} (${input.portion}×)`;
  return saveConnectorMeal(db, userId, {
    description,
    items: scaled,
    source: "cache",
    day,
    savedMealId: row.id,
  });
}

/** A weigh-in now, in the user's unit. */
export async function addWeighInTool(
  db: DbClient,
  userId: string,
  input: { weight: number; unit: "lb" | "kg" },
): Promise<ToolAnswer> {
  const profile = await profileOf(db, userId);
  const kg = weighInKg(input.weight, input.unit);
  if (kg === null)
    throw new ToolError(
      "That weight doesn't look right. Check the number and unit.",
      "bad_weight",
    );
  const { data, error } = await db
    .from("weigh_ins")
    .insert({
      user_id: userId,
      measured_at: new Date().toISOString(),
      weight_kg: kg,
      source: "manual",
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(`weigh_ins insert: ${error?.code}`);
  const shown = shownWeight(kg, weightUnit(profile.units));
  return {
    data: { saved: { kind: "weigh_in", id: data.id, weight: shown } },
    text: `Saved a weigh-in of ${shown}. (Log id ${data.id}; undo_log removes it.)`,
  };
}

/**
 * A run typed in by hand. The answer gives the day type and targets only,
 * never the distance or calories burned (rule 3).
 */
export async function logRunTool(
  db: DbClient,
  userId: string,
  input: { distance: number; unit: "mi" | "km"; day?: string },
): Promise<ToolAnswer> {
  const day = await resolveDay(db, userId, input.day);
  const meters = parseDistance(String(input.distance), input.unit);
  if (meters === null)
    throw new ToolError(
      `Enter the distance in ${input.unit === "mi" ? "miles" : "km"} (0.1 to ${input.unit === "mi" ? 100 : 160}).`,
      "bad_distance",
    );
  const { data: weighIn } = await db
    .from("weigh_ins")
    .select("weight_kg")
    .eq("user_id", userId)
    .order("measured_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const { data, error } = await db
    .from("workouts")
    .insert({
      user_id: userId,
      type: "run",
      started_at: new Date().toISOString(),
      local_date: day.date,
      distance_m: meters,
      calories_estimate: runCaloriesEstimate(
        meters,
        weighIn ? Number(weighIn.weight_kg) : null,
      ),
      source: "manual",
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(`workouts insert: ${error?.code}`);
  const dayAnswer = await getToday(db, userId, day.date);
  return {
    data: { saved: { kind: "run", id: data.id }, day: dayAnswer.data },
    text: `Saved the run. (Log id ${data.id}; undo_log removes it.)\n\n${dayAnswer.text}`,
  };
}

/** Meals, weigh-ins and hand-entered runs from the last `days` days. */
export async function recentLogsTool(
  db: DbClient,
  userId: string,
  days: number,
): Promise<ToolAnswer> {
  const profile = await profileOf(db, userId);
  const today = localDate(new Date(), profile.timezone);
  const since = addDays(today, -(days - 1));
  // A day early for weigh-ins, which are filtered by local date below.
  const sinceInstant = new Date(`${addDays(since, -1)}T00:00:00Z`);
  const [meals, weighIns, runs] = await Promise.all([
    db
      .from("meal_logs")
      .select(
        "id, local_date, logged_at, input_text, items, calories, protein_g, via",
      )
      .eq("user_id", userId)
      .gte("local_date", since)
      .order("logged_at", { ascending: false })
      .limit(40),
    db
      .from("weigh_ins")
      .select("id, measured_at, weight_kg")
      .eq("user_id", userId)
      .gte("measured_at", sinceInstant.toISOString())
      .order("measured_at", { ascending: false })
      .limit(10),
    db
      .from("workouts")
      .select("id, local_date, started_at")
      .eq("user_id", userId)
      .eq("type", "run")
      .eq("source", "manual")
      .gte("local_date", since)
      .limit(10),
  ]);
  for (const r of [meals, weighIns, runs])
    if (r.error) throw new Error(`recent logs: ${r.error.code}`);
  const unit = weightUnit(profile.units);
  const entries = sortRecent([
    ...(meals.data ?? []).map((m) =>
      recentMeal({
        ...m,
        calories: Number(m.calories),
        protein_g: Number(m.protein_g),
      }),
    ),
    ...(weighIns.data ?? [])
      .map((w) =>
        recentWeighIn(
          w,
          unit,
          localDate(new Date(w.measured_at), profile.timezone),
        ),
      )
      .filter((w) => w.date >= since),
    ...(runs.data ?? []).map(recentRun),
  ]);
  return {
    data: { today, since, entries },
    text: recentText(entries, days),
  };
}

/**
 * Deletes one of the user's own logs. Runs only those entered by hand; Strava
 * activities are managed in the app.
 */
export async function undoLogTool(
  db: DbClient,
  userId: string,
  input: { kind: LogKind; id: string },
): Promise<ToolAnswer> {
  const { data, error } =
    input.kind === "run"
      ? await db
          .from("workouts")
          .delete()
          .eq("user_id", userId)
          .eq("id", input.id)
          .eq("type", "run")
          .eq("source", "manual")
          .select("id")
      : await db
          .from(input.kind === "meal" ? "meal_logs" : "weigh_ins")
          .delete()
          .eq("user_id", userId)
          .eq("id", input.id)
          .select("id");
  if (error) throw new Error(`undo: ${error.code}`);
  if (!data?.length)
    throw new ToolError(
      "Nothing to remove: that log isn't there. Check recent_logs.",
      "not_found",
    );
  const label = { meal: "meal", weigh_in: "weigh-in", run: "run" }[input.kind];
  return {
    data: { removed: { kind: input.kind, id: input.id } },
    text: `Removed the ${label}.`,
  };
}
