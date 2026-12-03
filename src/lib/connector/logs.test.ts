import { describe, expect, it } from "vitest";
import type { MealItem } from "@/lib/meals/item-schema";
import { mealTotals } from "@/lib/meals/meal-math";
import {
  recentMeal,
  recentRun,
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
  const run = recentRun({
    id: "b",
    local_date: "2026-12-03",
    started_at: "2026-12-03T14:00:00Z",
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
    expect(undoSchema.safeParse({ kind: "pilates", id }).success).toBe(false);
    expect(undoSchema.safeParse({ kind: "meal", id: "1" }).success).toBe(false);
  });
});
