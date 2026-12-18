import { describe, expect, it } from "vitest";
import { weeklyReview } from "@/lib/review/weekly";
import { mealFiber } from "@/lib/meals/fiber";
import {
  historyDayLine,
  historyDays,
  historyMoreBefore,
  historyRangeText,
  historySummary,
  type HistoryTargets,
} from "./history";

const range = { from: "2026-12-01", to: "2026-12-03" };
const nutrients = (fiber: number) => ({
  totals: { fiber_g: fiber },
  partial: [],
});
const logs = [
  {
    local_date: "2026-12-01",
    calories: 500,
    protein_g: 40,
    nutrients: nutrients(8),
  },
  {
    local_date: "2026-12-01",
    calories: 700.4,
    protein_g: 70.04,
    nutrients: nutrients(10),
  },
  { local_date: "2026-12-03", calories: 900, protein_g: 60, nutrients: null },
];
const targets = new Map<string, HistoryTargets>([
  ["2026-12-01", { dayType: "run", protein_g: 110, calories: 2000 }],
  ["2026-12-02", { dayType: "rest", protein_g: 100, calories: 1700 }],
  ["2026-12-03", { dayType: "long_run", protein_g: 120, calories: null }],
]);

describe("historyDays", () => {
  const days = historyDays(range, logs, targets);

  it("lists every day newest first, including empty ones", () => {
    expect(days.map((d) => d.date)).toEqual([
      "2026-12-03",
      "2026-12-02",
      "2026-12-01",
    ]);
    expect(days[1]).toMatchObject({
      meals: 0,
      calories: 0,
      fiber_g: null,
      day_type: "rest",
    });
  });

  it("adds up each day's meals", () => {
    expect(days[2]).toMatchObject({
      meals: 2,
      calories: 1200,
      protein_g: 110,
      fiber_g: 18,
      fiber_incomplete: 0,
      targets: { protein_g: 110, calories: 2000 },
    });
  });

  it("counts meals without fiber numbers instead of treating them as 0", () => {
    expect(days[0]).toMatchObject({ fiber_g: 0, fiber_incomplete: 1 });
  });
});

describe("historyDayLine", () => {
  const days = historyDays(range, logs, targets);
  it("shows totals against targets", () => {
    expect(historyDayLine(days[2])).toBe(
      "2026-12-01, Run day: 1200 of 2000 kcal, 110 of 110 g protein, 18 g fiber, 2 meals",
    );
  });
  it("shows days without a calorie target and empty days", () => {
    expect(historyDayLine(days[0])).toBe(
      "2026-12-03, Long run day (no calorie deficit): 900 kcal, 60 of 120 g protein, 0 g fiber (1 meal without fiber numbers), 1 meal",
    );
    expect(historyDayLine(days[1])).toBe(
      "2026-12-02, Rest day: nothing logged",
    );
  });
});

describe("historySummary and text", () => {
  const days = historyDays(range, logs, targets);
  const review = weeklyReview({
    start: range.from,
    end: range.to,
    logs: logs.map((l) => ({
      ...l,
      source: "ai" as const,
      fiber: mealFiber(l.nutrients),
    })),
    fiberTarget: 28,
    targets,
    weightPerWeek: -0.5,
    unit: "lb",
  });
  const summary = historySummary(days, review);

  it("uses the review's averages and counts days protein was reached", () => {
    expect(summary).toMatchObject({
      days: 3,
      days_logged: 2,
      protein_met_days: 1,
    });
    expect(summary.weight).toEqual({ perWeek: -0.5, unit: "lb" });
  });

  it("writes no weekly suggestion and pages back", () => {
    const text = historyRangeText({
      range,
      first_meal_logged: "2026-11-20",
      summary,
      days,
      more_before: historyMoreBefore(range.from, "2026-11-20"),
    });
    expect(text).toContain("2026-12-01 to 2026-12-03: 2 of 3 days logged.");
    expect(text).toContain("target reached on 1 of 2 logged days");
    expect(text).toContain("Weight trend at 2026-12-03: -0.5 lb a week.");
    expect(text).toContain("call get_history again with to=2026-11-30");
    expect(text).not.toMatch(/Monday|this week/);
  });
});

describe("historyMoreBefore", () => {
  it("points before the range only when older meals exist", () => {
    expect(historyMoreBefore("2026-12-01", "2026-11-20")).toBe("2026-11-30");
    expect(historyMoreBefore("2026-12-01", "2026-12-01")).toBeNull();
    expect(historyMoreBefore("2026-12-01", null)).toBeNull();
  });
});
