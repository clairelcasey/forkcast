import { addDays } from "@/lib/meals/days";
import { share, type Share } from "@/lib/stats/stats";
import { DEFAULT_FIBER_TARGET_G, type MealFiber } from "@/lib/meals/fiber";

// The Monday weekly review (spec "Core flows" 7). Plain, tested code: no AI,
// and only the user's own rows. Wording stays neutral (CLAUDE.md rule 7):
// the weekly trend is the headline, never a single day.

/** Days with fewer logs than this make the averages unreliable. */
export const MIN_LOGGED_DAYS = 4;
/** Protein under this share of target gets a suggestion. */
const PROTEIN_SHORT_RATIO = 0.9;
/** Fiber under this share of the goal gets a suggestion. */
const FIBER_SHORT_RATIO = 0.75;
/** …but only when most meals had full fiber numbers (else it reads low). */
const FIBER_MIN_COMPLETE = 0.8;
/** Calories under this share of target: suggest eating more (guardrail). */
const CALORIES_LOW_RATIO = 0.8;
/** Calories over this share of target get a neutral note. */
const CALORIES_HIGH_RATIO = 1.1;
/** Saved-meal suggestion: enough AI-parsed logs, few from saved meals. */
const MIN_LOGS_FOR_CACHE_TIP = 5;
const LOW_CACHE_RATE = 0.3;
/** Smaller weekly changes read as "steady" (in the user's unit). */
const STEADY_PER_WEEK = 0.1;

/** Weekday of a YYYY-MM-DD date, 0 = Sunday … 6 = Saturday. */
export function weekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export const isMonday = (date: string) => weekday(date) === 1;

/** The last full Monday–Sunday week before `today`. */
export function lastWeek(today: string): { start: string; end: string } {
  // Days since this week's Monday (Monday = 0 … Sunday = 6).
  const sinceMonday = (weekday(today) + 6) % 7;
  const start = addDays(today, -sinceMonday - 7);
  return { start, end: addDays(start, 6) };
}

export type ReviewLog = {
  local_date: string;
  calories: number;
  protein_g: number;
  source: "ai" | "cache" | "manual" | "label";
  /** From meal_logs.nutrients; missing = unknown. */
  fiber?: MealFiber;
};

export type ReviewTargets = { protein_g: number; calories: number | null };

export type ReviewInput = {
  start: string;
  end: string;
  logs: ReviewLog[];
  /** Targets for each day of the week, by date. */
  targets: Map<string, ReviewTargets>;
  /** Trend change per week in the user's unit, or null without a trend. */
  weightPerWeek: number | null;
  unit: "lb" | "kg";
  /** The daily fiber goal (the same every day). */
  fiberTarget?: number;
};

export type WeeklyReview = {
  start: string;
  end: string;
  daysLogged: number;
  /** Averages over the days with logs; null when nothing was logged. */
  protein: { average: number; target: number } | null;
  calories: { average: number; target: number } | null;
  /**
   * Average over logged days with any fiber number. `complete` is the share
   * of the week's meals with full numbers (the rest make it read low).
   */
  fiber: { average: number; target: number; complete: number } | null;
  weight: { perWeek: number; unit: "lb" | "kg" } | null;
  /** Logs that came from a saved meal (no AI call). */
  cacheHitRate: Share;
  headline: string;
  suggestion: string;
};

const average = (xs: number[]) =>
  xs.length === 0 ? null : xs.reduce((s, x) => s + x, 0) / xs.length;

export function weightLine(perWeek: number, unit: "lb" | "kg"): string {
  if (Math.abs(perWeek) < STEADY_PER_WEEK) return "Weight steady";
  const amount = `${Math.abs(perWeek).toFixed(1)} ${unit} a week`;
  return perWeek < 0 ? `Weight down ${amount}` : `Weight up ${amount}`;
}

export function weeklyReview(input: ReviewInput): WeeklyReview {
  const { start, end } = input;
  const logs = input.logs.filter(
    (l) => l.local_date >= start && l.local_date <= end,
  );

  const perDay = new Map<
    string,
    { calories: number; protein_g: number; fiber_g: number | null }
  >();
  for (const l of logs) {
    const day = perDay.get(l.local_date) ?? {
      calories: 0,
      protein_g: 0,
      fiber_g: null,
    };
    day.calories += Number(l.calories);
    day.protein_g += Number(l.protein_g);
    if (l.fiber?.g != null) day.fiber_g = (day.fiber_g ?? 0) + l.fiber.g;
    perDay.set(l.local_date, day);
  }
  const days = [...perDay.entries()];

  const proteinAvg = average(days.map(([, d]) => d.protein_g));
  const proteinTarget = average(
    days.flatMap(([date]) => {
      const t = input.targets.get(date);
      return t ? [t.protein_g] : [];
    }),
  );
  // Calories only over logged days that had a calorie target.
  const withCalorieTarget = days.flatMap(([date, d]) => {
    const target = input.targets.get(date)?.calories;
    return target == null ? [] : [{ eaten: d.calories, target }];
  });
  const caloriesAvg = average(withCalorieTarget.map((d) => d.eaten));
  const caloriesTarget = average(withCalorieTarget.map((d) => d.target));

  const protein =
    proteinAvg === null || proteinTarget === null
      ? null
      : { average: Math.round(proteinAvg), target: Math.round(proteinTarget) };
  const calories =
    caloriesAvg === null || caloriesTarget === null
      ? null
      : {
          average: Math.round(caloriesAvg),
          target: Math.round(caloriesTarget),
        };
  const fiberAvg = average(
    days.flatMap(([, d]) => (d.fiber_g === null ? [] : [d.fiber_g])),
  );
  const fiber =
    fiberAvg === null
      ? null
      : {
          average: Math.round(fiberAvg),
          target: input.fiberTarget ?? DEFAULT_FIBER_TARGET_G,
          complete: logs.filter((l) => l.fiber?.complete).length / logs.length,
        };
  const weight =
    input.weightPerWeek === null
      ? null
      : { perWeek: input.weightPerWeek, unit: input.unit };
  const cacheHitRate = share(
    logs.filter((l) => l.source === "cache").length,
    logs.length,
  );

  return {
    start,
    end,
    daysLogged: days.length,
    protein,
    calories,
    fiber,
    weight,
    cacheHitRate,
    headline: headline(days.length, protein, weight),
    suggestion: suggestion(
      days.length,
      protein,
      calories,
      fiber,
      logs,
      cacheHitRate,
    ),
  };
}

function headline(
  daysLogged: number,
  protein: WeeklyReview["protein"],
  weight: WeeklyReview["weight"],
): string {
  if (weight) return weightLine(weight.perWeek, weight.unit);
  if (protein) return `Protein averaged ${protein.average}g a day`;
  if (daysLogged === 0) return "No meals logged last week";
  return `${daysLogged} days logged`;
}

/** One suggestion for the week: the first rule that applies. */
function suggestion(
  daysLogged: number,
  protein: WeeklyReview["protein"],
  calories: WeeklyReview["calories"],
  fiber: WeeklyReview["fiber"],
  logs: ReviewLog[],
  cacheHitRate: Share,
): string {
  if (daysLogged < MIN_LOGGED_DAYS) {
    return "Logging on most days this week will make next Monday's review clearer.";
  }
  // Guardrail first: eating well under target matters more than protein.
  if (calories && calories.average < calories.target * CALORIES_LOW_RATIO) {
    return "Intake ran well under target. A little more on training days may help.";
  }
  if (protein && protein.average < protein.target * PROTEIN_SHORT_RATIO) {
    const gap = protein.target - protein.average;
    return `Protein averaged ${gap}g under target. One protein-rich snack a day would close most of it.`;
  }
  if (
    fiber &&
    fiber.complete >= FIBER_MIN_COMPLETE &&
    fiber.average < fiber.target * FIBER_SHORT_RATIO
  ) {
    const gap = fiber.target - fiber.average;
    return `Fiber averaged ${gap}g under the goal. A serving of beans, berries or oats a day would close most of it.`;
  }
  const aiLogs = logs.filter((l) => l.source === "ai").length;
  if (
    aiLogs >= MIN_LOGS_FOR_CACHE_TIP &&
    (cacheHitRate.rate ?? 0) < LOW_CACHE_RATE
  ) {
    return "Save the meals you eat often. They log instantly and skip the AI.";
  }
  if (calories && calories.average > calories.target * CALORIES_HIGH_RATIO) {
    const gap = calories.average - calories.target;
    return `Intake averaged about ${gap} kcal above target. Portions on your most-logged meals are a good place to look.`;
  }
  return "Close to target all week. Keep the same routine.";
}
