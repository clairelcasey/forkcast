import { describe, expect, it } from "vitest";
import { mealItemsSchema } from "@/lib/meals/item-schema";
import { itemMacros } from "@/lib/meals/meal-math";
import type { FoodEntry } from "@/server/nutrition/types";
import {
  buildIngredients,
  cleanSourceUrl,
  recipeIngredientInputSchema,
  recipeTotals,
  servingMeal,
  servingQuantity,
  servingsFromYield,
  recipeStepsSchema,
  storedIngredientsSchema,
  storedSteps,
  type RecipeIngredientInput,
} from "./recipe";

// Made-up recipe with USDA-shaped entries (rule 8).
const entry = (
  id: string,
  name: string,
  per100: [number, number, number, number],
  unit: "g" | "ml" = "g",
): FoodEntry => ({
  provider: "usda",
  providerId: id,
  name,
  brand: null,
  basis: { amount: 100, unit },
  calories: per100[0],
  protein_g: per100[1],
  carbs_g: per100[2],
  fat_g: per100[3],
  serving: null,
  kind: "SR Legacy",
});

const foods = new Map<string, FoodEntry>([
  ["usda:1", entry("1", "Tofu, raw, firm", [144, 17.3, 2.8, 8.7])],
  ["usda:2", entry("2", "Oil, olive", [884, 0, 0, 100])],
  ["usda:3", entry("3", "Rice, white, cooked", [130, 2.7, 28.2, 0.3])],
]);

const input = (x: Partial<RecipeIngredientInput>): RecipeIngredientInput =>
  recipeIngredientInputSchema.parse({ line: "x", ...x });

const tofuBowl = [
  input({
    line: "1 block tofu (400 g)",
    name: "Tofu",
    food_id: "usda:1",
    amount: 400,
    unit: "g",
  }),
  input({
    line: "3 tbsp olive oil",
    name: "Olive oil",
    food_id: "usda:2",
    amount: 40.5,
    unit: "g",
    kept: 0.5,
  }),
  input({
    line: "3 cups cooked rice",
    name: "Rice",
    food_id: "usda:3",
    amount: 474,
    unit: "g",
  }),
  input({ line: "salt to taste", skip: "to taste" }),
];

describe("buildIngredients", () => {
  it("stores whole-recipe numbers per line, with oil kept applied", () => {
    const r = buildIngredients(tofuBowl, foods);
    if (!r.ok) throw new Error(r.problems.join());
    expect(storedIngredientsSchema.parse(r.ingredients)).toHaveLength(4);
    const [tofu, oil, , salt] = r.ingredients;
    expect(tofu).toMatchObject({
      status: "matched",
      calories: 576,
      protein_g: 69.2,
    });
    // Half of 40.5 g of oil ends up in the dish.
    expect(oil).toMatchObject({
      amount: 40.5,
      kept: 0.5,
      calories: 179,
      fat_g: 20.3,
    });
    expect(salt).toMatchObject({ status: "skipped", reason: "to taste" });
    expect(recipeTotals(r.ingredients)).toEqual({
      calories: 1371,
      protein_g: 82,
      carbs_g: 144.9,
      fat_g: 56.5,
    });
  });

  it("keeps household measures for display without changing the numbers", () => {
    const measures = new Map([["usda:2", [{ label: "1 tbsp", grams: 13.5 }]]]);
    const r = buildIngredients(tofuBowl, foods, measures);
    if (!r.ok) throw new Error(r.problems.join());
    const stored = storedIngredientsSchema.parse(r.ingredients);
    expect(stored[1]).toMatchObject({
      portions: [{ label: "1 tbsp", grams: 13.5 }],
      calories: 179,
    });
    expect(stored[0]).not.toHaveProperty("portions");
    expect(recipeTotals(stored).calories).toBe(1371);
  });

  it("refuses lines without a USDA entry instead of guessing", () => {
    const r = buildIngredients(
      [input({ line: "1 cup mystery sauce", amount: 240, unit: "g" })],
      foods,
    );
    expect(r).toEqual({
      ok: false,
      problems: [
        '"1 cup mystery sauce" has no USDA entry. Search for one, or ask the user.',
      ],
    });
  });

  it("refuses unknown ids and unit mismatches", () => {
    const r = buildIngredients(
      [
        input({ line: "a", food_id: "usda:9", amount: 1, unit: "g" }),
        input({ line: "b", food_id: "usda:2", amount: 1, unit: "ml" }),
      ],
      foods,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems).toHaveLength(2);
  });

  it("skips only salt, water and the like", () => {
    const r = buildIngredients(
      [
        input({ line: "1/2 cup parmesan", skip: "small amount" }),
        input({ line: "water", skip: "no calories" }),
      ],
      foods,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems[0]).toContain("parmesan");
  });

  it("accepts printed label numbers that add up, and refuses ones that don't", () => {
    const good = buildIngredients(
      [
        input({
          line: "1 package Acme dumplings (300 g)",
          amount: 300,
          unit: "g",
          label: {
            serving_amount: 100,
            serving_unit: "g",
            calories: 200,
            protein_g: 8,
            carbs_g: 26,
            fat_g: 7,
          },
        }),
      ],
      foods,
    );
    if (!good.ok) throw new Error(good.problems.join());
    expect(good.ingredients[0]).toMatchObject({ calories: 600, protein_g: 24 });

    const bad = buildIngredients(
      [
        input({
          line: "Acme dumplings",
          amount: 300,
          unit: "g",
          label: {
            serving_amount: 100,
            serving_unit: "g",
            calories: 2000,
            protein_g: 8,
            carbs_g: 26,
            fat_g: 7,
          },
        }),
      ],
      foods,
    );
    expect(bad.ok).toBe(false);
  });
});

describe("servingMeal", () => {
  it("splits into servings whose totals equal the sum of items", () => {
    const r = buildIngredients(tofuBowl, foods);
    if (!r.ok) throw new Error();
    const meal = servingMeal(r.ingredients, 4);
    expect(mealItemsSchema.parse(meal.items)).toHaveLength(3);
    const sum = meal.items.reduce((t, i) => t + itemMacros(i).calories, 0);
    expect(Math.abs(meal.calories - sum)).toBeLessThanOrEqual(1);
    expect(meal.calories).toBe(343); // 1371 / 4
    expect(meal.items[1]).toMatchObject({
      name: "Olive oil",
      quantity: "¼ of 3 tbsp olive oil",
      amount: 5.1,
      food: { providerId: "2" },
    });
  });

  it("marks label lines on the meal items", () => {
    const r = buildIngredients(
      [
        input({
          line: "Acme dumplings",
          amount: 300,
          unit: "g",
          label: {
            serving_amount: 100,
            serving_unit: "g",
            calories: 200,
            protein_g: 8,
            carbs_g: 26,
            fat_g: 7,
          },
        }),
      ],
      foods,
    );
    if (!r.ok) throw new Error();
    const [item] = servingMeal(r.ingredients, 2).items;
    expect(item).toMatchObject({ calories: 300, label: { kind: "package" } });
    expect(item.food).toBeUndefined();
  });
});

describe("yield and links", () => {
  it("reads servings from the recipe's yield", () => {
    expect(servingsFromYield("4 servings")).toBe(4);
    expect(servingsFromYield("Serves 8 to 12")).toBe(8);
    expect(servingsFromYield("6-8")).toBe(6);
    expect(servingsFromYield("a big pot")).toBeNull();
    expect(servingsFromYield("48 cookies")).toBeNull();
  });

  it("writes serving shares", () => {
    expect(servingQuantity("3 tbsp oil", 1)).toBe("3 tbsp oil");
    expect(servingQuantity("3 tbsp oil", 2)).toBe("½ of 3 tbsp oil");
    expect(servingQuantity("2 cups rice", 6)).toBe("1/6 of 2 cups rice");
    expect(servingQuantity("2 cups rice", 2.5)).toBe("1/2.5 of 2 cups rice");
  });

  it("keeps https links without tracking", () => {
    expect(
      cleanSourceUrl("https://example.com/r/tofu?utm_source=x&id=3#comments"),
    ).toBe("https://example.com/r/tofu?id=3");
    expect(cleanSourceUrl("http://example.com/r")).toBeNull();
    expect(cleanSourceUrl("javascript:alert(1)")).toBeNull();
    expect(cleanSourceUrl("https://user:pw@example.com/")).toBeNull();
  });
});

describe("steps", () => {
  it("keeps steps as written, without their numbers", () => {
    expect(
      recipeStepsSchema.parse([
        "1. Heat the oven to 400°F.",
        "Step 2: Toss the tofu with oil.",
        "3) Roast 25 minutes.",
        "  Serve.  ",
      ]),
    ).toEqual([
      "Heat the oven to 400°F.",
      "Toss the tofu with oil.",
      "Roast 25 minutes.",
      "Serve.",
    ]);
  });

  it("keeps numbers that start a step's text", () => {
    expect(recipeStepsSchema.parse(["2 cups of the broth go in now."])).toEqual(
      ["2 cups of the broth go in now."],
    );
  });

  it("refuses too many or too long", () => {
    expect(recipeStepsSchema.safeParse(Array(61).fill("Stir.")).success).toBe(
      false,
    );
    expect(
      recipeStepsSchema.safeParse(Array(30).fill("é".repeat(1000))).success,
    ).toBe(false);
  });

  it("reads stored steps leniently", () => {
    expect(storedSteps(null)).toEqual([]);
    expect(storedSteps(["Stir."])).toEqual(["Stir."]);
    expect(storedSteps("not a list")).toEqual([]);
  });
});
