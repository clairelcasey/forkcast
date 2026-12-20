import "server-only";
import { atSameTimeOn, MAX_DAYS_BACK, addDays } from "@/lib/meals/days";
import { createClient } from "@/lib/supabase/server";
import { localDate } from "@/lib/targets/targets";
import { misdatedLogs, type MisdatedLog } from "@/lib/time/time-zone";

// The user's time zone and moving meals between days, shared by the app and
// the connector. Runs as the user under RLS; no service role.

/** Saves the time zone; `auto` keeps following the phone. */
export async function saveTimeZone(
  userId: string,
  timeZone: string,
  auto: boolean,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("profiles")
    .update({ timezone: timeZone, timezone_auto: auto })
    .eq("user_id", userId);
  if (error) throw new Error(`profiles update: ${error.code}`);
}

export type MisdatedMeal = MisdatedLog & { name: string; at: string };

/** Meals of the last week filed under another day than in `timeZone`. */
export async function misdatedMeals(
  userId: string,
  timeZone: string,
): Promise<MisdatedMeal[]> {
  const supabase = await createClient();
  const today = localDate(new Date(), timeZone);
  // A day either side: a log's stored day can differ from its time by one.
  const { data, error } = await supabase
    .from("meal_logs")
    .select("id, local_date, logged_at, input_text, items")
    .eq("user_id", userId)
    .gte("local_date", addDays(today, -MAX_DAYS_BACK - 1))
    .order("logged_at", { ascending: true })
    .limit(500);
  if (error) throw new Error(`meal_logs select: ${error.code}`);
  const rows = data ?? [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  return misdatedLogs(rows, timeZone, today, MAX_DAYS_BACK).map((m) => {
    const row = byId.get(m.id)!;
    return {
      ...m,
      at: row.logged_at,
      name: row.input_text ?? "Meal",
    };
  });
}

/**
 * Moves the user's own meals to other days (same local time of day). Days
 * must be loggable (today back to MAX_DAYS_BACK); returns the ids moved.
 */
export async function moveMeals(
  userId: string,
  timeZone: string,
  moves: { id: string; day: string }[],
): Promise<{ moved: string[]; missing: string[] }> {
  const supabase = await createClient();
  const ids = moves.map((m) => m.id);
  const { data, error } = await supabase
    .from("meal_logs")
    .select("id, logged_at")
    .eq("user_id", userId)
    .in("id", ids);
  if (error) throw new Error(`meal_logs select: ${error.code}`);
  const found = new Map((data ?? []).map((r) => [r.id, r.logged_at]));
  const moved: string[] = [];
  const missing: string[] = [];
  for (const m of moves) {
    const at = found.get(m.id);
    if (!at) {
      missing.push(m.id);
      continue;
    }
    const { error: updateError } = await supabase
      .from("meal_logs")
      .update({
        local_date: m.day,
        logged_at: atSameTimeOn(new Date(at), m.day, timeZone).toISOString(),
      })
      .eq("user_id", userId)
      .eq("id", m.id);
    if (updateError) throw new Error(`meal_logs update: ${updateError.code}`);
    moved.push(m.id);
  }
  return { moved, missing };
}
