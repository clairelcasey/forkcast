import "server-only";
import {
  historyDays,
  historyMoreBefore,
  historyRangeText,
  historySummary,
  DEFAULT_HISTORY_DAYS,
} from "@/lib/connector/history";
import { logRange } from "@/lib/connector/logs";
import { skinHistory, skinHistoryLines } from "@/lib/skin/days";
import type { DbClient } from "@/lib/supabase/server";
import { localDate } from "@/lib/targets/targets";
import { rangeReview } from "@/server/review";
import { firstSkinEntry, skinLogs } from "@/server/skin";
import { weightSummary } from "@/server/weight";
import { throwIfDbError, ToolError, type ToolAnswer } from "./run-tool";

/**
 * Day-by-day totals against targets and the range's averages (#86), as the
 * token's user under RLS. Read only: days never opened get their targets
 * computed, not saved. Day types and targets only, never workouts (rule 3).
 */
export async function getHistoryTool(
  db: DbClient,
  userId: string,
  input: { days?: number; from?: string; to?: string },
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
  const r = logRange(today, { days: DEFAULT_HISTORY_DAYS, ...input });
  if (!r.ok) throw new ToolError(r.error, "bad_range");
  const { range } = r;

  const weight = await weightSummary(
    userId,
    today,
    Number(profile.max_loss_lb_per_week),
  );
  const [{ review, logs, targets }, first, skinRows, firstSkin] =
    await Promise.all([
      rangeReview(
        userId,
        { start: range.from, end: range.to },
        {
          ...profile,
          units: profile.units === "metric" ? "metric" : "imperial",
          long_run_distance_m: Number(profile.long_run_distance_m),
        },
        {
          estimatedBaseline: weight.maintenance,
          lossCorrection: weight.lossCorrection,
        },
        profile.fiber_target_g,
      ),
      db
        .from("meal_logs")
        .select("local_date")
        .eq("user_id", userId)
        .order("local_date", { ascending: true })
        .limit(1)
        .maybeSingle(),
      skinLogs(userId, range, 1000),
      firstSkinEntry(userId),
    ]);
  if (first.error) throw new Error(`meal_logs: ${first.error.code}`);

  const first_meal_logged = first.data?.local_date ?? null;
  const days = historyDays(range, logs, targets);
  const summary = historySummary(days, review);
  const more_before = historyMoreBefore(range.from, first_meal_logged);
  const skin = skinHistory(range, skinRows, firstSkin);
  const skinLines = skinHistoryLines(skin);
  return {
    data: {
      today,
      from: range.from,
      to: range.to,
      first_meal_logged,
      more_before,
      summary,
      days,
      skin,
    },
    text: [
      historyRangeText({
        range,
        first_meal_logged,
        summary,
        days,
        more_before,
      }),
      ...skinLines,
    ].join("\n"),
  };
}
