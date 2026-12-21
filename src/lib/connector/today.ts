// What the claude.ai connector's get_today tool returns. Plain code.
// Rule 3: Claude may see the day type and targets, never workouts or Strava
// data, so this uses DayTargets.adjusted instead of the reason line (which
// names run distances).

import type { DayTargets, DayType } from "@/lib/targets/day-type";
import { remaining, sumMacros } from "@/lib/targets/targets";
import { mealName } from "@/lib/meals/meal-name";
import { dayFiber, mealFiber } from "@/lib/meals/fiber";

export type TodayMeal = {
  logged_at: string;
  input_text: string | null;
  items: unknown;
  calories: number;
  protein_g: number;
  source: string;
  /** meal_logs.nutrients; fiber is read from it (issue #38). */
  nutrients?: unknown;
};

export type TodayView = {
  date: string;
  is_today: boolean;
  day_type: DayType;
  day_label: string;
  /** Fiber is the same goal every day. */
  targets: { protein_g: number; calories: number | null; fiber_g: number };
  /** Why the calorie target differs from the usual one, in plain words. */
  target_notes: string[];
  /**
   * `fiber_g` counts only meals with fiber numbers; `fiber_incomplete` is how
   * many meals lacked them (so the real amount is higher).
   */
  eaten: {
    protein_g: number;
    calories: number;
    fiber_g: number;
    fiber_incomplete: number;
  };
  /** Left to reach each target; `past` is how far over it (shown neutrally). */
  remaining: {
    protein_g: { left: number; past: number };
    calories: { left: number; past: number } | null;
    fiber_g: { left: number; past: number };
  };
  meals: {
    time: string;
    name: string;
    calories: number;
    protein_g: number;
    /** Null when the meal has no fiber number. */
    fiber_g: number | null;
    source: string;
  }[];
};

export const DAY_LABELS: Record<DayType, string> = {
  rest: "Rest day",
  strength: "Pilates or strength day",
  run: "Run day",
  long_run: "Long run day (no calorie deficit)",
};

const round1 = (x: number) => Math.round(x * 10) / 10;

export function todayView({
  date,
  today,
  targets,
  meals,
  timeZone,
  fiberTarget,
}: {
  date: string;
  today: string;
  targets: DayTargets;
  fiberTarget: number;
  meals: TodayMeal[];
  timeZone: string;
}): TodayView {
  const eaten = sumMacros(meals);
  const fiber = dayFiber(meals.map((m) => ({ nutrients: m.nutrients })));
  const notes: string[] = [];
  if (targets.calories === null)
    notes.push(
      "No calorie target yet: it's estimated after a few weeks of logs.",
    );
  if (targets.adjusted.forRun)
    notes.push("Calories include extra for today's run.");
  if (targets.adjusted.slowLoss)
    notes.push("Calories raised because weight is dropping quickly.");
  if (targets.adjusted.floor) notes.push("Calories set to the calorie floor.");

  const time = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  });

  return {
    date,
    is_today: date === today,
    day_type: targets.dayType,
    day_label: DAY_LABELS[targets.dayType],
    targets: {
      protein_g: targets.protein_g,
      calories: targets.calories,
      fiber_g: fiberTarget,
    },
    target_notes: notes,
    eaten: {
      protein_g: round1(eaten.protein_g),
      calories: Math.round(eaten.calories),
      fiber_g: fiber.eaten,
      fiber_incomplete: fiber.incomplete,
    },
    remaining: {
      protein_g: remaining(targets.protein_g, eaten.protein_g),
      calories:
        targets.calories === null
          ? null
          : remaining(targets.calories, eaten.calories),
      fiber_g: remaining(fiberTarget, fiber.eaten),
    },
    meals: meals.map((m) => ({
      time: time.format(new Date(m.logged_at)),
      name: mealName(m),
      calories: Math.round(Number(m.calories)),
      protein_g: round1(Number(m.protein_g)),
      fiber_g: mealFiber(m.nutrients).g,
      source: m.source,
    })),
  };
}

/** A short text version, for clients that show text rather than JSON. */
export function todayText(v: TodayView): string {
  const lines = [
    `${v.day_label}, ${v.date}${v.is_today ? " (today)" : ""}`,
    `Protein: ${v.eaten.protein_g} of ${v.targets.protein_g} g` +
      (v.remaining.protein_g.past
        ? ` (+${v.remaining.protein_g.past})`
        : `, ${v.remaining.protein_g.left} left`),
  ];
  if (v.targets.calories === null || v.remaining.calories === null) {
    lines.push(`Calories: ${v.eaten.calories} eaten (no target yet)`);
  } else {
    lines.push(
      `Calories: ${v.eaten.calories} of ${v.targets.calories}` +
        (v.remaining.calories.past
          ? ` (+${v.remaining.calories.past})`
          : `, ${v.remaining.calories.left} left`),
    );
  }
  lines.push(
    `Fiber: ${Math.round(v.eaten.fiber_g)} of ${v.targets.fiber_g} g` +
      (v.remaining.fiber_g.past
        ? ` (+${v.remaining.fiber_g.past})`
        : `, ${v.remaining.fiber_g.left} left`) +
      (v.eaten.fiber_incomplete
        ? ` (${v.eaten.fiber_incomplete} meal${v.eaten.fiber_incomplete === 1 ? "" : "s"} without full fiber numbers)`
        : ""),
  );
  for (const note of v.target_notes) lines.push(note);
  lines.push(
    v.meals.length
      ? `Meals: ${v.meals.map((m) => `${m.time} ${m.name} (${m.calories} kcal, ${m.protein_g} g protein${m.fiber_g === null ? "" : `, ${m.fiber_g} g fiber`}${m.source === "estimate" ? ", Claude's estimate" : ""})`).join("; ")}`
      : "No meals logged yet.",
  );
  return lines.join("\n");
}
