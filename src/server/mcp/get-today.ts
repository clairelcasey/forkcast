import "server-only";
import { todayView, todayText } from "@/lib/connector/today";
import { skinDayEntries, skinDayLine } from "@/lib/skin/days";
import { localClock } from "@/lib/time/time-zone";
import { isLoggableDate, isReadableDate } from "@/lib/meals/days";
import type { DbClient } from "@/lib/supabase/server";
import { localDate } from "@/lib/targets/targets";
import { targetsForDate } from "@/server/day-targets";
import { skinLogs } from "@/server/skin";
import { weightSummary } from "@/server/weight";
import { throwIfDbError, ToolError, type ToolAnswer } from "./run-tool";

/**
 * Targets, what's eaten and what's left for a day, as the token's user.
 * The same plain-code targets as the home screen; no workouts in the answer
 * (rule 3).
 */
export async function getToday(
  db: DbClient,
  userId: string,
  day: string | undefined,
): Promise<ToolAnswer> {
  const { data: profile, error: profileError } = await db
    .from("profiles")
    .select(
      "timezone, units, protein_rest_g, protein_strength_g, protein_run_g, protein_long_run_g, baseline_calories, rest_day_deficit, calorie_floor, long_run_distance_m, max_loss_lb_per_week, fiber_target_g",
    )
    .eq("user_id", userId)
    .maybeSingle();
  throwIfDbError(profileError);
  if (!profile)
    throw new ToolError("Forkcast couldn't find your profile.", "no_profile");

  const today = localDate(new Date(), profile.timezone);
  if (day !== undefined && !isReadableDate(day, today)) {
    throw new ToolError(
      `Pick a past day as YYYY-MM-DD. Today is ${today}.`,
      "bad_day",
    );
  }
  const date = day ?? today;
  // Days the app can still open save their targets as it does; older days
  // are read only (#86).
  const save = isLoggableDate(date, today);

  const weight = await weightSummary(
    userId,
    today,
    Number(profile.max_loss_lb_per_week),
  );
  const [targets, { data: meals, error }] = await Promise.all([
    targetsForDate(
      userId,
      date,
      {
        ...profile,
        units: profile.units === "metric" ? "metric" : "imperial",
        long_run_distance_m: Number(profile.long_run_distance_m),
      },
      {
        estimatedBaseline: weight.maintenance,
        lossCorrection: weight.lossCorrection,
      },
      { save },
    ),
    db
      .from("meal_logs")
      .select(
        "logged_at, input_text, items, calories, protein_g, source, nutrients",
      )
      .eq("user_id", userId)
      .eq("local_date", date)
      .order("logged_at", { ascending: true }),
  ]);
  if (error) throw new Error(`meal_logs: ${error.code}`);

  const view = todayView({
    date,
    today,
    targets,
    meals: (meals ?? []).map((m) => ({
      ...m,
      calories: Number(m.calories),
      protein_g: Number(m.protein_g),
    })),
    timeZone: profile.timezone,
    fiberTarget: profile.fiber_target_g,
  });
  // The time zone and local time, so Claude can tell when Forkcast's idea of
  // "today" doesn't match the user's (set_time_zone fixes it).
  const clock = localClock(new Date(), profile.timezone);
  return {
    data: { ...view, time_zone: profile.timezone, local_time: clock },
    text: `${todayText(view)}\nTime zone: ${profile.timezone} (it's ${clock} there${date === today ? "" : `, ${today}`}).`,
  };
}

/**
 * The get_today tool: getToday plus the day's skin log entries, so Claude
 * sees them beside the meals. (Write tools' answers use getToday alone.)
 */
export async function getTodayTool(
  db: DbClient,
  userId: string,
  day: string | undefined,
): Promise<ToolAnswer> {
  const answer = await getToday(db, userId, day);
  const date = String(answer.data.date);
  const skin = skinDayEntries(await skinLogs(userId, { from: date, to: date }));
  const line = skinDayLine(skin);
  return {
    data: { ...answer.data, skin },
    text: line ? `${answer.text}\n${line}` : answer.text,
  };
}
