// What the claude.ai connector's get_today tool returns. Plain code.
// Rule 3: Claude may see the day type and targets, never workouts or Strava
// data, so this uses DayTargets.adjusted instead of the reason line (which
// names run distances).

import type { DayTargets, DayType } from "@/lib/targets/day-type";
import { remaining, sumMacros } from "@/lib/targets/targets";
import { mealName } from "@/lib/meals/meal-name";

export type TodayMeal = {
  logged_at: string;
  input_text: string | null;
  items: unknown;
  calories: number;
  protein_g: number;
  source: string;
};

export type TodayView = {
  date: string;
  is_today: boolean;
  day_type: DayType;
  day_label: string;
  targets: { protein_g: number; calories: number | null };
  /** Why the calorie target differs from the usual one, in plain words. */
  target_notes: string[];
  eaten: { protein_g: number; calories: number };
  /** Left to reach each target; `past` is how far over it (shown neutrally). */
  remaining: {
    protein_g: { left: number; past: number };
    calories: { left: number; past: number } | null;
  };
  meals: {
    time: string;
    name: string;
    calories: number;
    protein_g: number;
    source: string;
  }[];
};

const DAY_LABELS: Record<DayType, string> = {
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
}: {
  date: string;
  today: string;
  targets: DayTargets;
  meals: TodayMeal[];
  timeZone: string;
}): TodayView {
  const eaten = sumMacros(meals);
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
    targets: { protein_g: targets.protein_g, calories: targets.calories },
    target_notes: notes,
    eaten: {
      protein_g: round1(eaten.protein_g),
      calories: Math.round(eaten.calories),
    },
    remaining: {
      protein_g: remaining(targets.protein_g, eaten.protein_g),
      calories:
        targets.calories === null
          ? null
          : remaining(targets.calories, eaten.calories),
    },
    meals: meals.map((m) => ({
      time: time.format(new Date(m.logged_at)),
      name: mealName(m),
      calories: Math.round(Number(m.calories)),
      protein_g: round1(Number(m.protein_g)),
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
  for (const note of v.target_notes) lines.push(note);
  lines.push(
    v.meals.length
      ? `Meals: ${v.meals.map((m) => `${m.time} ${m.name} (${m.calories} kcal, ${m.protein_g} g protein)`).join("; ")}`
      : "No meals logged yet.",
  );
  return lines.join("\n");
}
