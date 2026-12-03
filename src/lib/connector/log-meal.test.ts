import { describe, expect, it } from "vitest";
import { mealItemsSchema } from "@/lib/meals/item-schema";
import { mealTotals } from "@/lib/meals/meal-math";
import type { FoodDetail } from "@/server/nutrition/types";
import { buildItems, logItemSchema, searchResult, usdaIdOf } from "./log-meal";

const egg: FoodDetail = {
  provider: "usda",
  providerId: "171287",
  name: "Egg, whole, raw, fresh",
  brand: null,
  basis: { amount: 100, unit: "g" },
  calories: 143,
  protein_g: 12.56,
  carbs_g: 0.72,
  fat_g: 9.51,
  serving: null,
  kind: "SR Legacy",
  portions: [{ label: "1 large", grams: 50 }],
};

const oatMilk: FoodDetail = {
  ...egg,
  providerId: "999",
  name: "Oat milk",
  brand: "Acme",
  basis: { amount: 100, unit: "ml" },
  calories: 48,
  protein_g: 1,
  serving: { amount: 240, unit: "ml", label: "1 cup" },
  kind: "Branded",
  portions: [],
};

describe("buildItems", () => {
  it("computes every number from the entry and amount", () => {
    const result = buildItems(
      [
        {
          food_id: "usda:171287",
          amount: 100,
          unit: "g",
          name: "Eggs",
          quantity: "2 large",
        },
        { food_id: "usda:999", amount: 240, unit: "ml" },
      ],
      [egg, oatMilk],
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.items).toEqual([
      expect.objectContaining({
        name: "Eggs",
        quantity: "2 large",
        calories: 143,
        protein_g: 12.6,
        portion: 1,
        amount: 100,
      }),
      expect.objectContaining({
        name: "Oat milk (Acme)",
        quantity: "240 ml",
        calories: 115.2,
        protein_g: 2.4,
      }),
    ]);
    // Stored items pass the same schema as the app's, without the measures.
    expect(mealItemsSchema.safeParse(result.items).success).toBe(true);
    expect(result.items[0].food).not.toHaveProperty("portions");
    expect(mealTotals(result.items)).toEqual({ calories: 258, protein_g: 15 });
  });

  it("refuses ids that weren't found and unit mismatches", () => {
    const result = buildItems(
      [
        { food_id: "usda:1", amount: 50, unit: "g" },
        { food_id: "usda:999", amount: 50, unit: "g" },
      ],
      [egg, oatMilk],
    );
    expect(result).toEqual({
      ok: false,
      problems: [
        "usda:1 isn't in the database. Search again with search_foods.",
        "usda:999 (Oat milk) is measured in ml, not g.",
      ],
    });
  });
});

describe("logItemSchema", () => {
  it("accepts only database ids and sane amounts", () => {
    const ok = { food_id: "usda:171287", amount: 50, unit: "g" };
    expect(logItemSchema.safeParse(ok).success).toBe(true);
    for (const bad of [
      { ...ok, food_id: "171287" },
      { ...ok, food_id: "nutritionix:1" },
      { ...ok, amount: 0 },
      { ...ok, amount: 3001 },
      { ...ok, unit: "oz" },
      { ...ok, calories: 100 },
    ]) {
      // Extra keys like calories are stripped, never used.
      const parsed = logItemSchema.safeParse(bad);
      if (parsed.success) expect(parsed.data).not.toHaveProperty("calories");
      else expect(parsed.success).toBe(false);
    }
    expect(logItemSchema.safeParse({ ...ok, amount: 0 }).success).toBe(false);
    expect(usdaIdOf("usda:42")).toBe("42");
    expect(usdaIdOf("usda:42; drop")).toBeNull();
  });
});

describe("searchResult", () => {
  it("shows the basis, label serving and household measures", () => {
    expect(searchResult(egg)).toEqual({
      food_id: "usda:171287",
      name: "Egg, whole, raw, fresh",
      kind: "SR Legacy",
      unit: "g",
      nutrition_per: "100 g",
      calories: 143,
      protein_g: 12.56,
      carbs_g: 0.72,
      fat_g: 9.51,
      label_serving: null,
      household_measures: ["1 large = 50 g"],
    });
    expect(searchResult(oatMilk).label_serving).toBe("240 ml (1 cup)");
  });
});
