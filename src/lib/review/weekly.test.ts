import { describe, expect, it } from "vitest";
import {
  isMonday,
  lastWeek,
  weeklyReview,
  weightLine,
  type ReviewInput,
  type ReviewLog,
} from "./weekly";

// 2026-11-30 is a Monday.
const WEEK = { start: "2026-11-23", end: "2026-11-29" };
const DATES = [
  "2026-11-23",
  "2026-11-24",
  "2026-11-25",
  "2026-11-26",
  "2026-11-27",
  "2026-11-28",
  "2026-11-29",
];

function input(over: Partial<ReviewInput> = {}): ReviewInput {
  return {
    ...WEEK,
    logs: [],
    targets: new Map(
      DATES.map((d) => [d, { protein_g: 120, calories: 2000 }] as const),
    ),
    weightPerWeek: null,
    unit: "lb",
    ...over,
  };
}

/** One log per day for `days` days. */
function daily(
  days: number,
  calories: number,
  protein_g: number,
  source: ReviewLog["source"] = "manual",
): ReviewLog[] {
  return DATES.slice(0, days).map((local_date) => ({
    local_date,
    calories,
    protein_g,
    source,
  }));
}

describe("lastWeek", () => {
  it("is the previous Monday to Sunday, from any day of the week", () => {
    expect(lastWeek("2026-11-30")).toEqual(WEEK); // Monday
    expect(lastWeek("2026-12-03")).toEqual(WEEK); // Thursday
    expect(lastWeek("2026-12-06")).toEqual(WEEK); // Sunday
    expect(lastWeek("2026-12-07")).toEqual({
      start: "2026-11-30",
      end: "2026-12-06",
    });
  });

  it("knows Mondays", () => {
    expect(isMonday("2026-11-30")).toBe(true);
    expect(isMonday("2026-12-03")).toBe(false);
  });
});

describe("weeklyReview", () => {
  it("averages over logged days only, summing each day's meals", () => {
    const logs: ReviewLog[] = [
      ...daily(4, 1000, 60),
      ...daily(4, 1000, 60), // a second meal on the same days
    ];
    const r = weeklyReview(input({ logs }));
    expect(r.daysLogged).toBe(4);
    expect(r.protein).toEqual({ average: 120, target: 120 });
    expect(r.calories).toEqual({ average: 2000, target: 2000 });
  });

  it("ignores logs outside the week", () => {
    const logs: ReviewLog[] = [
      { local_date: "2026-11-22", calories: 500, protein_g: 10, source: "ai" },
      { local_date: "2026-11-30", calories: 500, protein_g: 10, source: "ai" },
    ];
    const r = weeklyReview(input({ logs }));
    expect(r.daysLogged).toBe(0);
    expect(r.protein).toBeNull();
    expect(r.cacheHitRate.total).toBe(0);
  });

  it("averages day targets, and skips days without a calorie target", () => {
    const targets = new Map([
      ["2026-11-23", { protein_g: 100, calories: null }],
      ["2026-11-24", { protein_g: 140, calories: 2400 }],
    ]);
    const r = weeklyReview(input({ logs: daily(2, 2000, 120), targets }));
    expect(r.protein).toEqual({ average: 120, target: 120 });
    expect(r.calories).toEqual({ average: 2000, target: 2400 });
  });

  it("has no calorie numbers before a baseline exists", () => {
    const targets = new Map(
      DATES.map((d) => [d, { protein_g: 120, calories: null }] as const),
    );
    const r = weeklyReview(input({ logs: daily(5, 1800, 120), targets }));
    expect(r.calories).toBeNull();
  });

  it("counts logs from saved meals as cache hits", () => {
    const logs = [...daily(3, 500, 30, "cache"), ...daily(1, 500, 30, "ai")];
    expect(weeklyReview(input({ logs })).cacheHitRate).toEqual({
      count: 3,
      total: 4,
      rate: 0.75,
    });
  });
});

describe("headline", () => {
  it("leads with the weight trend", () => {
    const r = weeklyReview(
      input({ logs: daily(5, 2000, 120), weightPerWeek: -0.42 }),
    );
    expect(r.headline).toBe("Weight down 0.4 lb a week");
    expect(r.weight).toEqual({ perWeek: -0.42, unit: "lb" });
  });

  it("falls back to protein, then to what was logged", () => {
    expect(weeklyReview(input({ logs: daily(5, 2000, 110) })).headline).toBe(
      "Protein averaged 110g a day",
    );
    expect(weeklyReview(input()).headline).toBe("No meals logged last week");
  });

  it("reads small changes as steady", () => {
    expect(weightLine(0.05, "kg")).toBe("Weight steady");
    expect(weightLine(0.3, "kg")).toBe("Weight up 0.3 kg a week");
  });
});

describe("suggestion", () => {
  const tip = (over: Partial<ReviewInput>) =>
    weeklyReview(input(over)).suggestion;

  it("asks for more logging when there were few days", () => {
    expect(tip({ logs: daily(3, 2000, 120) })).toMatch(/Logging on most days/);
  });

  it("puts eating well under target first (guardrail)", () => {
    // Protein is short too, but the calorie note wins.
    expect(tip({ logs: daily(5, 1500, 80) })).toMatch(/well under target/);
  });

  it("names the protein gap", () => {
    expect(tip({ logs: daily(5, 2000, 100) })).toBe(
      "Protein averaged 20g under target. One protein-rich snack a day would close most of it.",
    );
  });

  it("suggests saving meals when most logs went through the AI", () => {
    expect(tip({ logs: daily(6, 2000, 120, "ai") })).toMatch(/Save the meals/);
    expect(tip({ logs: daily(6, 2000, 120, "cache") })).toMatch(
      /Keep the same routine/,
    );
  });

  it("notes intake above target neutrally", () => {
    const s = tip({ logs: daily(5, 2300, 120) });
    expect(s).toBe(
      "Intake averaged about 300 kcal above target. Portions on your most-logged meals are a good place to look.",
    );
    expect(s).not.toMatch(/over|too much|bad/i);
  });

  it("says keep going when targets were close", () => {
    expect(tip({ logs: daily(5, 2050, 118) })).toBe(
      "Close to target all week. Keep the same routine.",
    );
  });

  const withFiber = (logs: ReviewLog[], g: number, complete = true) =>
    logs.map((l) => ({ ...l, fiber: { g, complete } }));

  it("names the fiber gap after protein", () => {
    expect(tip({ logs: withFiber(daily(5, 2000, 120), 14) })).toBe(
      "Fiber averaged 14g under the goal. A serving of beans, berries or oats a day would close most of it.",
    );
    // Protein comes first.
    expect(tip({ logs: withFiber(daily(5, 2000, 100), 14) })).toMatch(
      /^Protein/,
    );
  });

  it("skips the fiber tip when many meals lacked fiber numbers", () => {
    expect(tip({ logs: withFiber(daily(5, 2000, 120), 14, false) })).toMatch(
      /Close to target/,
    );
  });
});

describe("fiber", () => {
  it("averages fiber over days with fiber numbers, against the goal", () => {
    const logs: ReviewLog[] = [
      ...daily(2, 1000, 60).map((l) => ({
        ...l,
        fiber: { g: 10, complete: true },
      })),
      // A second meal on day one: 10 + 6 = 16.
      { ...daily(1, 500, 20)[0], fiber: { g: 6, complete: true } },
      // A day with no fiber numbers is left out of the average.
      { ...daily(3, 900, 50)[2] },
    ];
    const r = weeklyReview(input({ logs, fiberTarget: 30 }));
    expect(r.fiber).toEqual({ average: 13, target: 30, complete: 0.75 });
  });

  it("is null without any fiber numbers, with the default goal otherwise", () => {
    expect(weeklyReview(input({ logs: daily(3, 900, 50) })).fiber).toBeNull();
    const logs = daily(1, 900, 50).map((l) => ({
      ...l,
      fiber: { g: 20, complete: true },
    }));
    expect(weeklyReview(input({ logs })).fiber?.target).toBe(28);
  });
});
