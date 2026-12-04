import { describe, expect, it } from "vitest";
import type { MealItem } from "@/lib/meals/item-schema";
import type { FoodEntry } from "@/server/nutrition/types";
import { recipeFromSavedMeal, sameServing, shareOf } from "./from-saved-meal";
import { mealTotals } from "@/lib/meals/meal-math";
import { servingMeal } from "./recipe";

// Made-up entries and a made-up home meal (rule 8).
const tofu: FoodEntry = {
  provider: "usda",
  providerId: "1",
  name: "Tofu, extra firm",
  brand: null,
  basis: { amount: 100, unit: "g" },
  calories: 83,
  protein_g: 10,
  carbs_g: 2,
  fat_g: 5,
  serving: null,
  kind: "SR Legacy",
};
const beans: FoodEntry = {
  ...tofu,
  providerId: "2",
  name: "Green beans, raw",
  calories: 31,
  protein_g: 1.8,
  carbs_g: 7,
  fat_g: 0.2,
};

const item = (
  name: string,
  quantity: string,
  food?: FoodEntry,
  amount?: number,
  calories = 0,
  protein_g = 0,
): MealItem => {
  const f = food && amount ? amount / 100 : 0;
  return {
    name,
    quantity,
    calories: food ? Math.round(food.calories * f * 10) / 10 : calories,
    protein_g: food ? Math.round(food.protein_g * f * 10) / 10 : protein_g,
    portion: 1,
    confidence: "high",
    ...(food ? { food, amount } : {}),
  };
};

const meal = {
  id: "m1",
  name: "Tofu and green beans",
  items: [
    item("Extra-firm tofu", "½ of 14 oz package", tofu, 198.5),
    item("Green beans", "½ of ¾ lb", beans, 170.1),
    item("Chili crunch", "½ of 3 tbsp", undefined, undefined, 165, 1.5),
  ],
};

describe("shareOf", () => {
  it("reads the share and the whole-recipe amount", () => {
    expect(shareOf("½ of 3 tbsp")).toEqual({ servings: 2, rest: "3 tbsp" });
    expect(shareOf("1/6 of 2 cups")).toEqual({ servings: 6, rest: "2 cups" });
    expect(shareOf("2 eggs")).toBeNull();
    expect(shareOf("1/1 of 2 cups")).toBeNull();
  });
});

describe("recipeFromSavedMeal", () => {
  it("rebuilds the whole recipe from one serving", () => {
    const r = recipeFromSavedMeal(meal)!;
    expect(r.servings).toBe(2);
    expect(r.ingredients[0]).toMatchObject({
      line: "14 oz package Extra-firm tofu",
      name: "Extra-firm tofu",
      amount: 397,
      unit: "g",
      calories: 329.5,
    });
    expect(r.ingredients[2]).toMatchObject({
      unit: "serving",
      amount: 2,
      calories: 330,
      label: { per: 1, calories: 165 },
    });
  });

  it("gives back the same serving, so old logs and numbers match", () => {
    const r = recipeFromSavedMeal(meal)!;
    expect(sameServing(r, meal.items)).toBe(true);
    const serving = servingMeal(r.ingredients, r.servings);
    expect(serving.items[1].quantity).toBe("½ of ¾ lb Green beans");
    expect(serving.calories).toBe(mealTotals(meal.items).calories);
  });

  it("leaves ordinary saved meals alone", () => {
    expect(
      recipeFromSavedMeal({
        ...meal,
        items: [meal.items[0], { ...meal.items[1], quantity: "1 cup" }],
      }),
    ).toBeNull();
    expect(
      recipeFromSavedMeal({
        ...meal,
        items: [meal.items[0], { ...meal.items[1], quantity: "⅓ of ¾ lb" }],
      }),
    ).toBeNull();
    expect(recipeFromSavedMeal({ ...meal, items: [meal.items[0]] })).toBeNull();
  });
});
