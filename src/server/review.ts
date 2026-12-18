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
  type DayType,
  type TargetAdjustments,
  type TargetProfile,
} from "@/lib/targets/day-type";
import { kgToLb, weightTrend } from "@/lib/weight/trend";
import { mealFiber } from "@/lib/meals/fiber";

/** Enough weigh-ins before the range ends for the 4-week trend window. */
const WEIGHT_LOOKBACK_DAYS = 28;
/** PostgREST's row cap; 92 days of meals stays far below it. */
const MAX_LOGS = 1000;

/** The rows behind a review of any range of days (also get_history, #86). */
export type RangeReview = {
  review: WeeklyReview;
  logs: {
    local_date: string;
    calories: number;
    protein_g: number;
    nutrients: unknown;
  }[];
  /** Every day of the range: its saved targets, or computed ones. */
  targets: Map<string, ReviewTargets & { dayType: DayType }>;
};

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
  return (
    await rangeReview(
      userId,
      lastWeek(today),
      profile,
      adjustments,
      fiberTarget,
    )
  ).review;
}

/** The review's numbers for `start`–`end` (at most a few months). */
export async function rangeReview(
  userId: string,
  { start, end }: { start: string; end: string },
  profile: TargetProfile,
  adjustments: TargetAdjustments,
  fiberTarget: number,
): Promise<RangeReview> {
  const supabase = await createClient();
  // Trend as of the end of the range (UTC midnight is close enough here).
  const rangeEnd = new Date(`${addDays(end, 1)}T00:00:00Z`);
  const weightSince = new Date(rangeEnd);
  weightSince.setUTCDate(weightSince.getUTCDate() - WEIGHT_LOOKBACK_DAYS);

  const [logs, saved, workouts, weighIns] = await Promise.all([
    supabase
      .from("meal_logs")
      .select("local_date, calories, protein_g, source, nutrients")
      .eq("user_id", userId)
      .gte("local_date", start)
      .lte("local_date", end)
      .order("local_date")
      .limit(MAX_LOGS),
    supabase
      .from("day_targets")
      .select("date, day_type, protein_g, calories")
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
      .lt("measured_at", rangeEnd.toISOString()),
  ]);
  for (const r of [logs, saved, workouts, weighIns]) {
    if (r.error) throw new Error(`review query failed: ${r.error.code}`);
  }

  const targets: RangeReview["targets"] = new Map();
  for (let date = start; date <= end; date = addDays(date, 1)) {
    const row = saved.data?.find((t) => t.date === date);
    if (row) {
      targets.set(date, {
        dayType: row.day_type as DayType,
        protein_g: row.protein_g,
        calories: row.calories,
      });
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
    targets.set(date, {
      dayType: t.dayType,
      protein_g: t.protein_g,
      calories: t.calories,
    });
  }

  const trend = weightTrend(
    (weighIns.data ?? []).map((w) => ({
      measuredAt: new Date(w.measured_at),
      kg: Number(w.weight_kg),
    })),
    rangeEnd,
  );
  const unit = profile.units === "metric" ? "kg" : "lb";
  const rows = (logs.data ?? []).map((l) => ({
    local_date: l.local_date,
    calories: Number(l.calories),
    protein_g: Number(l.protein_g),
    source: l.source as "ai" | "cache" | "manual" | "label",
    nutrients: l.nutrients as unknown,
  }));

  const review = weeklyReview({
    start,
    end,
    logs: rows.map((l) => ({ ...l, fiber: mealFiber(l.nutrients) })),
    fiberTarget,
    targets,
    weightPerWeek: trend
      ? unit === "lb"
        ? kgToLb(trend.kgPerWeek)
        : trend.kgPerWeek
      : null,
    unit,
  });
  return { review, logs: rows, targets };
}
