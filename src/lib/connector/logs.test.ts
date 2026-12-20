import { describe, expect, it } from "vitest";
import type { MealItem } from "@/lib/meals/item-schema";
import { mealTotals } from "@/lib/meals/meal-math";
import {
  historyText,
  logRange,
  MAX_RECENT_DAYS,
  recentMeal,
  recentWorkout,
  recentSkin,
  recentText,
  recentWeighIn,
  savedMealLine,
  savedMealResult,
  scaleSavedItems,
  shownWeight,
  sortRecent,
  undoSchema,
  weighInKg,
  weightUnit,
  wholeDays,
  type RecentEntry,
} from "./logs";

// Made-up meal (rule 8).
const bowl: MealItem[] = [
  {
    name: "Rice",
    quantity: "1 cup cooked",
    calories: 205,
    protein_g: 4.3,
    portion: 1,
    confidence: null,
  },
  {
    name: "Chicken",
    quantity: "100 g",
    calories: 165,
    protein_g: 31,
    portion: 1.5,
    confidence: null,
  },
];

describe("scaleSavedItems", () => {
  it("scales every item's portion and keeps its numbers", () => {
    const half = scaleSavedItems(bowl, 0.5)!;
    expect(half.map((i) => i.portion)).toEqual([0.5, 0.75]);
    expect(half.map((i) => i.calories)).toEqual([205, 165]);
    expect(mealTotals(half).calories).toBe(226); // 102.5 + 123.75
  });

  it("leaves a whole helping unchanged", () => {
    expect(scaleSavedItems(bowl, 1)).toEqual(bowl);
  });

  it("refuses portions outside ¼ to 4 helpings", () => {
    expect(scaleSavedItems(bowl, 0.2)).toBeNull();
    expect(scaleSavedItems(bowl, 5)).toBeNull();
    expect(scaleSavedItems(bowl, Number.NaN)).toBeNull();
  });

  it("refuses when an item would leave the allowed range", () => {
    const small = [{ ...bowl[0], portion: 0.25 }];
    expect(scaleSavedItems(small, 0.25)).toBeNull();
    const big = [{ ...bowl[0], portion: 3 }];
    expect(scaleSavedItems(big, 4)).toBeNull();
  });
});

describe("savedMealResult", () => {
  it("lists items with what each adds", () => {
    const r = savedMealResult({
      id: "m1",
      name: "usual bowl",
      nickname: "bowl",
      items: bowl,
      calories: 453,
      protein_g: 50.8,
      useCount: 4,
    });
    expect(r.items[1]).toEqual({
      name: "Chicken",
      quantity: "1.5 × 100 g",
      calories: 248,
      protein_g: 46.5,
    });
    expect(savedMealLine(r)).toContain(
      'm1 usual bowl (nickname "bowl"): 453 kcal',
    );
  });
});

describe("weigh-ins", () => {
  it("converts to kg and rejects implausible numbers", () => {
    expect(weighInKg(150, "lb")).toBe(68.04);
    expect(weighInKg(70, "kg")).toBe(70);
    expect(weighInKg(15, "kg")).toBeNull();
    expect(weighInKg(1000, "lb")).toBeNull();
    expect(weighInKg(-1, "lb")).toBeNull();
  });

  it("shows weights in the user's unit", () => {
    expect(weightUnit("metric")).toBe("kg");
    expect(weightUnit("imperial")).toBe("lb");
    expect(shownWeight(68.04, "lb")).toBe("150.0 lb");
    expect(shownWeight(70, "kg")).toBe("70.0 kg");
  });
});

describe("recent logs", () => {
  const meal = recentMeal({
    id: "a",
    local_date: "2026-12-02",
    logged_at: "2026-12-02T18:00:00Z",
    input_text: "usual bowl",
    items: bowl,
    calories: 453,
    protein_g: 50.8,
    via: "connector",
  });
  const run = recentWorkout({
    id: "b",
    local_date: "2026-12-03",
    started_at: "2026-12-03T14:00:00Z",
    type: "run",
  });
  const weigh = recentWeighIn(
    { id: "c", measured_at: "2026-12-03T12:00:00Z", weight_kg: 68 },
    "kg",
    "2026-12-03",
  );

  it("sorts newest first", () => {
    expect(sortRecent([meal, weigh, run]).map((e) => e.id)).toEqual([
      "b",
      "c",
      "a",
    ]);
  });

  it("never shows run details (rule 3)", () => {
    expect(run.what).toBe("Run entered by hand");
    expect(JSON.stringify(run)).not.toMatch(/\bmi\b|\bkm\b|distance/);
  });

  it("shows Pilates and strength sessions by kind only, never the note", () => {
    const row = {
      id: "d",
      local_date: "2026-12-03",
      started_at: "2026-12-03T15:00:00Z",
      note: "leg press 3x10 90 lb",
    };
    const strength = recentWorkout({
      ...row,
      type: "strength",
      via: "connector",
    });
    expect(strength).toEqual({
      kind: "strength",
      id: "d",
      date: "2026-12-03",
      at: "2026-12-03T15:00:00Z",
      what: "Strength session entered by hand",
      from_claude: true,
    });
    expect(recentWorkout({ ...row, type: "pilates" }).what).toBe(
      "Pilates entered by hand",
    );
    expect(JSON.stringify(strength)).not.toMatch(/leg press|lb/);
  });

  it("writes a short text list", () => {
    const text = recentText([meal], 2);
    expect(text).toBe(
      "2026-12-02 meal a: usual bowl: 453 kcal, 50.8 g protein (from Claude)",
    );
    expect(recentText([], 1)).toBe("Nothing logged in the last day.");
  });

  it("accepts only known kinds and uuids for undo", () => {
    const id = "6f1c1c1e-2b6a-4f5e-9d63-3c1a3b0f1a2b";
    expect(undoSchema.safeParse({ kind: "meal", id }).success).toBe(true);
    expect(undoSchema.safeParse({ kind: "pilates", id }).success).toBe(true);
    expect(undoSchema.safeParse({ kind: "strength", id }).success).toBe(true);
    expect(undoSchema.safeParse({ kind: "strava", id }).success).toBe(false);
    expect(undoSchema.safeParse({ kind: "meal", id: "1" }).success).toBe(false);
  });
});

describe("history ranges (#84)", () => {
  const today = "2026-12-18";

  it("defaults to the last `days` days up to today", () => {
    expect(logRange(today, {})).toEqual({
      ok: true,
      range: { from: "2026-12-17", to: "2026-12-18" },
    });
    expect(logRange(today, { days: 30 })).toEqual({
      ok: true,
      range: { from: "2026-11-19", to: "2026-12-18" },
    });
  });

  it("takes any past range, and days back from `to`", () => {
    expect(logRange(today, { from: "2026-11-01", to: "2026-11-30" })).toEqual({
      ok: true,
      range: { from: "2026-11-01", to: "2026-11-30" },
    });
    expect(logRange(today, { to: "2026-11-30", days: 7 })).toEqual({
      ok: true,
      range: { from: "2026-11-24", to: "2026-11-30" },
    });
  });

  it(`allows up to ${MAX_RECENT_DAYS} days`, () => {
    expect(logRange(today, { days: MAX_RECENT_DAYS }).ok).toBe(true);
    expect(logRange(today, { from: "2026-01-01" })).toMatchObject({
      ok: false,
    });
  });

  it("refuses future, reversed and impossible dates", () => {
    expect(logRange(today, { to: "2026-12-19" })).toMatchObject({ ok: false });
    expect(
      logRange(today, { from: "2026-12-10", to: "2026-12-01" }),
    ).toMatchObject({ ok: false });
    expect(logRange(today, { to: "2026-02-30" })).toMatchObject({ ok: false });
    expect(logRange(today, { from: "2026-13-01" })).toMatchObject({
      ok: false,
    });
  });

  const entry = (id: string, date: string): RecentEntry => ({
    kind: "meal",
    id,
    date,
    at: `${date}T12:00:00Z`,
    what: "Toast",
    from_claude: false,
  });
  const entries = [
    entry("a", "2026-12-18"),
    entry("b", "2026-12-17"),
    entry("c", "2026-12-16"),
  ];

  it("keeps everything when nothing was cut", () => {
    expect(wholeDays(entries, [null, null])).toEqual({
      entries,
      more_before: null,
    });
  });

  it("drops the partly shown day and pages from it", () => {
    expect(wholeDays(entries, ["2026-12-16", null])).toEqual({
      entries: entries.slice(0, 2),
      more_before: "2026-12-16",
    });
    // The latest cut across kinds wins.
    expect(wholeDays(entries, ["2026-12-15", "2026-12-17"])).toEqual({
      entries: entries.slice(0, 1),
      more_before: "2026-12-17",
    });
  });

  it("keeps a single over-full day and pages from the day before", () => {
    const one = [entry("a", "2026-12-18"), entry("b", "2026-12-18")];
    expect(wholeDays(one, ["2026-12-18"])).toEqual({
      entries: one,
      more_before: "2026-12-17",
    });
  });

  it("writes the range, the first log and how to page back", () => {
    const text = historyText({
      range: { from: "2026-11-19", to: "2026-12-18" },
      today,
      entries: entries.slice(0, 1),
      first_meal_logged: "2026-11-21",
      more_before: "2026-12-17",
    });
    expect(text).toContain(
      "Logs for 2026-11-19 to 2026-12-18, newest first. First meal ever logged: 2026-11-21.",
    );
    expect(text).toContain("2026-12-18 meal a: Toast");
    expect(text).toContain(
      "call recent_logs again with to=2026-12-17 and from=2026-11-19.",
    );
    expect(
      historyText({
        range: { from: today, to: today },
        today,
        entries: [],
        first_meal_logged: null,
        more_before: null,
      }),
    ).toBe(
      `Logs for ${today}, newest first. No meals logged yet.\nNothing logged in this range.`,
    );
  });
});

describe("recentSkin", () => {
  it("lists a skin entry with its text and where it came from", () => {
    expect(
      recentSkin({
        id: "s1",
        local_date: "2026-12-18",
        logged_at: "2026-12-18T15:00:00Z",
        kind: "pimple",
        count: 1,
        areas: ["chin"],
        note: null,
        via: "connector",
      }),
    ).toEqual({
      kind: "skin",
      id: "s1",
      date: "2026-12-18",
      at: "2026-12-18T15:00:00Z",
      what: "Skin: 1 pimple (chin)",
      from_claude: true,
    });
  });
  it("undo accepts the skin kind", () => {
    expect(
      undoSchema.safeParse({
        kind: "skin",
        id: "6f1f8f0e-2b1a-4c47-9d0b-3b1b2f7a9c11",
      }).success,
    ).toBe(true);
  });
});
