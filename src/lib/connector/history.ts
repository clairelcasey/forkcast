// What the claude.ai connector's get_history tool returns (issue #86): a
// table of days and the range's averages. Plain code over the user's own
// rows; Claude never adds numbers up itself (rule 5). Day types and targets
// only, never workouts (rule 3). Neutral wording (rule 7).

import { addDays } from "@/lib/meals/days";
import { dayFiber } from "@/lib/meals/fiber";
import type { WeeklyReview } from "@/lib/review/weekly";
import type { DayType } from "@/lib/targets/day-type";
import { DAY_LABELS } from "./today";
import type { LogRange } from "./logs";

export type HistoryLog = {
  local_date: string;
  calories: number;
  protein_g: number;
  nutrients?: unknown;
};

export type HistoryTargets = {
  dayType: DayType;
  protein_g: number;
  calories: number | null;
};

/** Default number of days get_history covers. */
export const DEFAULT_HISTORY_DAYS = 14;

/** The day before `from` when meals were logged before it, for paging back. */
export function historyMoreBefore(
  from: string,
  firstMealLogged: string | null,
): string | null {
  return firstMealLogged !== null && firstMealLogged < from
    ? addDays(from, -1)
    : null;
}

export type HistoryDay = {
  date: string;
  day_type: DayType;
  meals: number;
  calories: number;
  protein_g: number;
  /** Null when nothing was logged. */
  fiber_g: number | null;
  /** Meals without full fiber numbers (the day's fiber reads low). */
  fiber_incomplete: number;
  targets: { protein_g: number; calories: number | null };
};

const round1 = (x: number) => Math.round(x * 10) / 10;

/** Every day of the range, newest first, with what was eaten and targets. */
export function historyDays(
  range: LogRange,
  logs: HistoryLog[],
  targets: Map<string, HistoryTargets>,
): HistoryDay[] {
  const byDate = new Map<string, HistoryLog[]>();
  for (const l of logs) {
    const list = byDate.get(l.local_date) ?? [];
    list.push(l);
    byDate.set(l.local_date, list);
  }
  const days: HistoryDay[] = [];
  for (let date = range.to; date >= range.from; date = addDays(date, -1)) {
    const meals = byDate.get(date) ?? [];
    const t = targets.get(date);
    const fiber = dayFiber(meals.map((m) => ({ nutrients: m.nutrients })));
    days.push({
      date,
      day_type: t?.dayType ?? "rest",
      meals: meals.length,
      calories: Math.round(meals.reduce((s, m) => s + m.calories, 0)),
      protein_g: round1(meals.reduce((s, m) => s + m.protein_g, 0)),
      fiber_g: meals.length ? fiber.eaten : null,
      fiber_incomplete: fiber.incomplete,
      targets: { protein_g: t?.protein_g ?? 0, calories: t?.calories ?? null },
    });
  }
  return days;
}

/** "2026-12-16, Run day: 1512 of 1900 kcal, 98 of 110 g protein, …". */
export function historyDayLine(d: HistoryDay): string {
  const head = `${d.date}, ${DAY_LABELS[d.day_type]}`;
  if (d.meals === 0) return `${head}: nothing logged`;
  const calories =
    d.targets.calories === null
      ? `${d.calories} kcal`
      : `${d.calories} of ${d.targets.calories} kcal`;
  const fiber =
    d.fiber_g === null
      ? ""
      : `, ${Math.round(d.fiber_g)} g fiber${d.fiber_incomplete ? ` (${d.fiber_incomplete} meal${d.fiber_incomplete === 1 ? "" : "s"} without fiber numbers)` : ""}`;
  return `${head}: ${calories}, ${d.protein_g} of ${d.targets.protein_g} g protein${fiber}, ${d.meals} meal${d.meals === 1 ? "" : "s"}`;
}

export type HistorySummary = {
  days: number;
  days_logged: number;
  /** Averages over logged days, against those days' targets. */
  protein: WeeklyReview["protein"];
  calories: WeeklyReview["calories"];
  fiber: WeeklyReview["fiber"];
  /** Days that reached the protein target. */
  protein_met_days: number;
  /** Weight change per week as of the range's end, in the user's unit. */
  weight: WeeklyReview["weight"];
};

/** The range's numbers: the weekly review's math, plus protein days met. */
export function historySummary(
  days: HistoryDay[],
  review: WeeklyReview,
): HistorySummary {
  return {
    days: days.length,
    days_logged: review.daysLogged,
    protein: review.protein,
    calories: review.calories,
    fiber: review.fiber,
    protein_met_days: days.filter(
      (d) => d.meals > 0 && d.protein_g >= d.targets.protein_g,
    ).length,
    weight: review.weight,
  };
}

const signed = (x: number) => `${x > 0 ? "+" : ""}${x}`;

export function historyRangeText(a: {
  range: LogRange;
  first_meal_logged: string | null;
  summary: HistorySummary;
  days: HistoryDay[];
  more_before: string | null;
}): string {
  const { summary: s } = a;
  const span =
    a.range.from === a.range.to
      ? a.range.from
      : `${a.range.from} to ${a.range.to}`;
  const lines = [
    `${span}: ${s.days_logged} of ${s.days} days logged.${a.first_meal_logged ? ` First meal ever logged: ${a.first_meal_logged}.` : " No meals logged yet."}`,
  ];
  if (s.protein)
    lines.push(
      `Protein: ${s.protein.average} g a day on average (target ${s.protein.target} g); target reached on ${s.protein_met_days} of ${s.days_logged} logged days.`,
    );
  if (s.calories)
    lines.push(
      `Calories: ${s.calories.average} a day on average (target ${s.calories.target}).`,
    );
  if (s.fiber)
    lines.push(
      `Fiber: ${s.fiber.average} g a day on average (goal ${s.fiber.target} g; ${Math.round(s.fiber.complete * 100)}% of meals had full fiber numbers).`,
    );
  if (s.weight)
    lines.push(
      `Weight trend at ${a.range.to}: ${signed(s.weight.perWeek)} ${s.weight.unit} a week.`,
    );
  lines.push("Days (newest first):", ...a.days.map(historyDayLine));
  if (a.more_before)
    lines.push(
      `For earlier days, call get_history again with to=${a.more_before}.`,
    );
  return lines.join("\n");
}
