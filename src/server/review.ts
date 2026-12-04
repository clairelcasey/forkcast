import "server-only";
import { addDays } from "@/lib/meals/days";
import {
  lastWeek,
  weeklyReview,
  type ReviewTargets,
  type WeeklyReview,
} from "@/lib/review/weekly";
import { createClient } from "@/lib/supabase/server";
import {
  dayTargets,
  type TargetAdjustments,
  type TargetProfile,
} from "@/lib/targets/day-type";
import { kgToLb, weightTrend } from "@/lib/weight/trend";
import { mealFiber } from "@/lib/meals/fiber";

/** Enough weigh-ins before the week ends for the 4-week trend window. */
const WEIGHT_LOOKBACK_DAYS = 28;

/**
 * Last week's review (plain code, no AI), from the user's own rows under
 * RLS. Uses each day's saved targets; days never opened get them computed
 * from that day's workouts with today's profile, without saving them.
 */
export async function lastWeekReview(
  userId: string,
  today: string,
  profile: TargetProfile,
  adjustments: TargetAdjustments,
  fiberTarget: number,
): Promise<WeeklyReview> {
  const supabase = await createClient();
  const { start, end } = lastWeek(today);
  // Trend as of the end of the week (UTC midnight is close enough here).
  const weekEnd = new Date(`${addDays(end, 1)}T00:00:00Z`);
  const weightSince = new Date(weekEnd);
  weightSince.setUTCDate(weightSince.getUTCDate() - WEIGHT_LOOKBACK_DAYS);

  const [logs, saved, workouts, weighIns] = await Promise.all([
    supabase
      .from("meal_logs")
      .select("local_date, calories, protein_g, source, nutrients")
      .eq("user_id", userId)
      .gte("local_date", start)
      .lte("local_date", end),
    supabase
      .from("day_targets")
      .select("date, protein_g, calories")
      .eq("user_id", userId)
      .gte("date", start)
      .lte("date", end),
    supabase
      .from("workouts")
      .select("local_date, type, distance_m, calories_estimate")
      .eq("user_id", userId)
      .gte("local_date", start)
      .lte("local_date", end),
    supabase
      .from("weigh_ins")
      .select("measured_at, weight_kg")
      .eq("user_id", userId)
      .gte("measured_at", weightSince.toISOString())
      .lt("measured_at", weekEnd.toISOString()),
  ]);
  for (const r of [logs, saved, workouts, weighIns]) {
    if (r.error) throw new Error(`weekly review query failed: ${r.error.code}`);
  }

  const targets = new Map<string, ReviewTargets>();
  for (let date = start; date <= end; date = addDays(date, 1)) {
    const row = saved.data?.find((t) => t.date === date);
    if (row) {
      targets.set(date, { protein_g: row.protein_g, calories: row.calories });
      continue;
    }
    const t = dayTargets(
      (workouts.data ?? [])
        .filter((w) => w.local_date === date)
        .map((w) => ({
          type: w.type as "run" | "pilates" | "strength" | "other",
          distance_m: w.distance_m === null ? null : Number(w.distance_m),
          calories_estimate:
            w.calories_estimate === null ? null : Number(w.calories_estimate),
        })),
      profile,
      adjustments,
    );
    targets.set(date, { protein_g: t.protein_g, calories: t.calories });
  }

  const trend = weightTrend(
    (weighIns.data ?? []).map((w) => ({
      measuredAt: new Date(w.measured_at),
      kg: Number(w.weight_kg),
    })),
    weekEnd,
  );
  const unit = profile.units === "metric" ? "kg" : "lb";

  return weeklyReview({
    start,
    end,
    logs: (logs.data ?? []).map((l) => ({
      local_date: l.local_date,
      calories: Number(l.calories),
      protein_g: Number(l.protein_g),
      source: l.source as "ai" | "cache" | "manual" | "label",
      fiber: mealFiber(l.nutrients),
    })),
    fiberTarget,
    targets,
    weightPerWeek: trend
      ? unit === "lb"
        ? kgToLb(trend.kgPerWeek)
        : trend.kgPerWeek
      : null,
    unit,
  });
}
