import "server-only";
import {
  historyText,
  logRange,
  recentMeal,
  recentPilates,
  recentRun,
  recentSkin,
  recentWeighIn,
  RECENT_LIMITS,
  savedMealLine,
  savedMealResult,
  scaleSavedItems,
  shownWeight,
  sortRecent,
  weighInKg,
  wholeDays,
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

/**
 * "I did Pilates" for a day (once per day, as in the app), which can make it
 * a Pilates or strength day. The answer gives the day type and targets only
 * (rule 3).
 */
export async function logPilatesTool(
  db: DbClient,
  userId: string,
  input: { day?: string },
): Promise<ToolAnswer> {
  const day = await resolveDay(db, userId, input.day);
  const { data: existing, error: findError } = await db
    .from("workouts")
    .select("id")
    .eq("user_id", userId)
    .eq("local_date", day.date)
    .eq("type", "pilates")
    .eq("source", "manual")
    .limit(1);
  if (findError) throw new Error(`workouts select: ${findError.code}`);
  let id = existing?.[0]?.id;
  const already = id !== undefined;
  if (!id) {
    const { data, error } = await db
      .from("workouts")
      .insert({
        user_id: userId,
        type: "pilates",
        started_at: day.loggedAt.toISOString(),
        local_date: day.date,
        source: "manual",
      })
      .select("id")
      .single();
    if (error || !data) throw new Error(`workouts insert: ${error?.code}`);
    id = data.id;
  }
  const dayAnswer = await getToday(db, userId, day.date);
  return {
    data: {
      saved: { kind: "pilates", id, already_logged: already },
      day: dayAnswer.data,
    },
    text: `${already ? `Pilates was already logged for ${day.date}.` : `Saved Pilates for ${day.date}.`} (Log id ${id}; undo_log with kind "pilates" removes it.)\n\n${dayAnswer.text}`,
  };
}

/** Rows past `limit` mean more exist: the date of the first one left out. */
function cutDate<T>(rows: T[], limit: number, date: (row: T) => string) {
  return rows.length > limit ? date(rows[limit]) : null;
}

/**
 * Meals, weigh-ins, hand-entered runs and Pilates, and skin entries for a range of days (issue #84):
 * the last `days` days, or `from`–`to`. Whole days only; `more_before`
 * pages back when a range holds more than one answer's worth.
 */
export async function recentLogsTool(
  db: DbClient,
  userId: string,
  input: { days?: number; from?: string; to?: string },
): Promise<ToolAnswer> {
  const profile = await profileOf(db, userId);
  const today = localDate(new Date(), profile.timezone);
  const checked = logRange(today, input);
  if (!checked.ok) throw new ToolError(checked.error, "bad_range");
  const { from, to } = checked.range;
  // A day either side for weigh-ins, which are filtered by local date below.
  const fromInstant = new Date(`${addDays(from, -1)}T00:00:00Z`);
  const toInstant = new Date(`${addDays(to, 2)}T00:00:00Z`);
  const [meals, weighIns, runs, pilates, skin, first] = await Promise.all([
    db
      .from("meal_logs")
      .select(
        "id, local_date, logged_at, input_text, items, calories, protein_g, via",
      )
      .eq("user_id", userId)
      .gte("local_date", from)
      .lte("local_date", to)
      .order("local_date", { ascending: false })
      .order("logged_at", { ascending: false })
      .limit(RECENT_LIMITS.meals + 1),
    db
      .from("weigh_ins")
      .select("id, measured_at, weight_kg")
      .eq("user_id", userId)
      .gte("measured_at", fromInstant.toISOString())
      .lt("measured_at", toInstant.toISOString())
      .order("measured_at", { ascending: false })
      .limit(RECENT_LIMITS.weighIns + 1),
    db
      .from("workouts")
      .select("id, local_date, started_at")
      .eq("user_id", userId)
      .eq("type", "run")
      .eq("source", "manual")
      .gte("local_date", from)
      .lte("local_date", to)
      .order("local_date", { ascending: false })
      .limit(RECENT_LIMITS.runs + 1),
    db
      .from("workouts")
      .select("id, local_date, started_at")
      .eq("user_id", userId)
      .eq("type", "pilates")
      .eq("source", "manual")
      .gte("local_date", from)
      .lte("local_date", to)
      .order("local_date", { ascending: false })
      .limit(RECENT_LIMITS.pilates + 1),
    db
      .from("skin_logs")
      .select("id, local_date, logged_at, kind, count, areas, note, via")
      .eq("user_id", userId)
      .gte("local_date", from)
      .lte("local_date", to)
      .order("local_date", { ascending: false })
      .order("logged_at", { ascending: false })
      .limit(RECENT_LIMITS.skin + 1),
    db
      .from("meal_logs")
      .select("local_date")
      .eq("user_id", userId)
      .order("local_date", { ascending: true })
      .limit(1)
      .maybeSingle(),
  ]);
  for (const r of [meals, weighIns, runs, pilates, skin, first])
    if (r.error) throw new Error(`recent logs: ${r.error.code}`);
  const unit = weightUnit(profile.units);
  // Local dates for every row the query returned, in range or not.
  const weighInAll = (weighIns.data ?? []).map((w) =>
    recentWeighIn(
      w,
      unit,
      localDate(new Date(w.measured_at), profile.timezone),
    ),
  );
  const inRange = (w: { date: string }) => w.date >= from && w.date <= to;
  const weighInRows = weighInAll
    .slice(0, RECENT_LIMITS.weighIns)
    .filter(inRange);
  // The first weigh-in left out only matters when it falls in the range.
  const weighInCut =
    weighInAll.length > RECENT_LIMITS.weighIns &&
    inRange(weighInAll[RECENT_LIMITS.weighIns])
      ? weighInAll[RECENT_LIMITS.weighIns].date
      : null;
  const mealRows = meals.data ?? [];
  const runRows = runs.data ?? [];
  const skinRows = skin.data ?? [];
  const pilatesRows = pilates.data ?? [];
  const { entries, more_before } = wholeDays(
    sortRecent([
      ...mealRows.slice(0, RECENT_LIMITS.meals).map((m) =>
        recentMeal({
          ...m,
          calories: Number(m.calories),
          protein_g: Number(m.protein_g),
        }),
      ),
      ...weighInRows,
      ...runRows.slice(0, RECENT_LIMITS.runs).map(recentRun),
      ...pilatesRows.slice(0, RECENT_LIMITS.pilates).map(recentPilates),
      ...skinRows.slice(0, RECENT_LIMITS.skin).map(recentSkin),
    ]),
    [
      cutDate(mealRows, RECENT_LIMITS.meals, (m) => m.local_date),
      weighInCut,
      cutDate(runRows, RECENT_LIMITS.runs, (r) => r.local_date),
      cutDate(pilatesRows, RECENT_LIMITS.pilates, (r) => r.local_date),
      cutDate(skinRows, RECENT_LIMITS.skin, (r) => r.local_date),
    ],
  );
  const first_meal_logged = first.data?.local_date ?? null;
  return {
    data: { today, from, to, first_meal_logged, more_before, entries },
    text: historyText({
      range: { from, to },
      today,
      entries,
      first_meal_logged,
      more_before,
    }),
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
    input.kind === "run" || input.kind === "pilates"
      ? await db
          .from("workouts")
          .delete()
          .eq("user_id", userId)
          .eq("id", input.id)
          .eq("type", input.kind)
          .eq("source", "manual")
          .select("id")
      : await db
          .from(
            {
              meal: "meal_logs" as const,
              weigh_in: "weigh_ins" as const,
              skin: "skin_logs" as const,
            }[input.kind],
          )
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
  const label = {
    meal: "meal",
    weigh_in: "weigh-in",
    run: "run",
    pilates: "Pilates session",
    skin: "skin entry",
  }[input.kind];
  return {
    data: { removed: { kind: input.kind, id: input.id } },
    text: `Removed the ${label}.`,
  };
}
