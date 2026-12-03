import { describe, expect, it } from "vitest";
import { mealTotals } from "@/lib/meals/meal-math";
import { mealItemsSchema } from "@/lib/meals/item-schema";
import { calorieChange, HEAVY_EDIT_CHANGE } from "@/lib/meals/edits";
import { buildDemoData, DEMO_DAYS, zonedTime } from "./data";

// Wednesday 2026-12-02, 9pm in New York.
const NOW = new Date("2026-12-03T02:00:00Z");
const TODAY = "2026-12-02";

describe("zonedTime", () => {
  it("converts New York wall time to UTC, across DST", () => {
    expect(
      zonedTime("2026-12-02", 8, 0, "America/New_York").toISOString(),
    ).toBe("2026-12-02T13:00:00.000Z");
    expect(
      zonedTime("2026-07-01", 8, 0, "America/New_York").toISOString(),
    ).toBe("2026-07-01T12:00:00.000Z");
  });
});

describe("buildDemoData", () => {
  const data = buildDemoData(NOW, TODAY);

  it("is repeatable for the same day", () => {
    expect(buildDemoData(NOW, TODAY)).toEqual(data);
  });

  it("covers the last two weeks and nothing after now", () => {
    const dates = new Set(data.logs.map((l) => l.localDate));
    expect(dates.size).toBe(DEMO_DAYS);
    expect([...dates].sort().at(-1)).toBe(TODAY);
    for (const l of data.logs) expect(new Date(l.loggedAt) <= NOW).toBe(true);
    for (const w of data.weighIns)
      expect(new Date(w.measuredAt) <= NOW).toBe(true);
  });

  it("only saves valid items, with totals that add up", () => {
    for (const log of data.logs) {
      expect(mealItemsSchema.safeParse(log.items).success).toBe(true);
      expect(mealTotals(log.items)).toEqual({
        calories: log.calories,
        protein_g: log.protein_g,
      });
    }
  });

  it("logs each meal by AI once, then from the saved meal", () => {
    const ai = data.logs.filter((l) => l.source === "ai");
    expect(new Set(ai.map((l) => l.mealKey)).size).toBe(ai.length);
    expect(ai.length).toBe(data.savedMeals.length);
    // Two Claude calls per AI parse.
    expect(data.aiCalls.length).toBe(ai.length * 2);
    expect(data.logs.some((l) => l.source === "cache")).toBe(true);
  });

  it("includes one heavily edited card (a candidate eval case)", () => {
    const heavy = data.logs.filter(
      (l) =>
        l.parsed?.edited &&
        calorieChange(l.parsed.calories, l.calories) > HEAVY_EDIT_CHANGE,
    );
    expect(heavy.map((l) => l.mealKey)).toEqual(["pasta"]);
  });

  it("has runs, a long run and Pilates", () => {
    const runs = data.workouts.filter((w) => w.type === "run");
    expect(runs.some((r) => (r.distanceM ?? 0) > 16000)).toBe(true);
    expect(data.workouts.some((w) => w.type === "pilates")).toBe(true);
    expect(data.weighIns.length).toBeGreaterThanOrEqual(6);
  });
});
