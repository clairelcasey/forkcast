import { describe, expect, it } from "vitest";
import type { FoodEntry } from "@/server/nutrition/types";
import {
  contributors,
  leversText,
  lighterOptions,
  lighterPhrase,
  withLighterLine,
} from "./levers";
import {
  buildIngredients,
  recipeIngredientInputSchema,
  servingMeal,
  type RecipeIngredientInput,
  type StoredIngredient,
} from "./recipe";

// Made-up pasta with USDA-shaped entries (rule 8).
const entry = (
  id: string,
  name: string,
  [calories, protein_g, carbs_g, fat_g]: number[],
): FoodEntry => ({
  provider: "usda",
  providerId: id,
  name,
  brand: null,
  basis: { amount: 100, unit: "g" },
  calories,
  protein_g,
  carbs_g,
  fat_g,
  serving: null,
  kind: "SR Legacy",
});

const foods = new Map<string, FoodEntry>([
  ["usda:1", entry("1", "Pasta, dry", [371, 13, 75, 1.5])],
  ["usda:2", entry("2", "Chicken breast, cooked", [165, 31, 0, 3.6])],
  ["usda:3", entry("3", "Cheese, parmesan, grated", [420, 29, 14, 28])],
  ["usda:4", entry("4", "Oil, olive", [884, 0, 0, 100])],
]);

const line = (x: Partial<RecipeIngredientInput>) =>
  recipeIngredientInputSchema.parse({ unit: "g", ...x });

const inputs = (amounts: number[]) => [
  line({
    line: "12 oz pasta",
    name: "Pasta",
    food_id: "usda:1",
    amount: amounts[0],
  }),
  line({
    line: "1 lb chicken",
    name: "Chicken",
    food_id: "usda:2",
    amount: amounts[1],
  }),
  line({
    line: "1 cup parmesan",
    name: "Parmesan",
    food_id: "usda:3",
    amount: amounts[2],
  }),
  line({
    line: "3 tbsp olive oil",
    name: "Olive oil",
    food_id: "usda:4",
    amount: amounts[3],
  }),
  line({ line: "salt", skip: "to taste" }),
];

const build = (amounts: number[]): StoredIngredient[] => {
  const r = buildIngredients(inputs(amounts), foods);
  if (!r.ok) throw new Error(r.problems.join());
  return r.ingredients;
};

const pasta = build([340, 454, 100, 42]);

describe("contributors", () => {
  it("ranks lines by calories per serving with share and protein", () => {
    const tops = contributors(pasta, 4);
    expect(tops.map((c) => c.name)).toEqual([
      "Pasta",
      "Chicken",
      "Parmesan",
      "Olive oil",
    ]);
    expect(tops[2]).toMatchObject({
      index: 2,
      calories: 105,
      protein_g: 7.3,
      protein_per_100kcal: 6.9,
    });
    expect(tops.reduce((t, c) => t + c.share, 0)).toBeGreaterThanOrEqual(99);
  });

  it("skips skipped lines", () => {
    expect(contributors(pasta, 4).some((c) => c.name === "salt")).toBe(false);
  });
});

describe("lighterOptions", () => {
  const options = lighterOptions(pasta, 4);

  it("offers cuts only on lines lower in protein than the recipe", () => {
    const names = new Set(options.map((o) => pasta[o.index].name));
    // The recipe has 7.6 g protein per 100 kcal. Chicken (18.8) carries the
    // protein and gets no options; parmesan (6.9), pasta and oil do.
    expect([...names].sort()).toEqual(["Olive oil", "Parmesan", "Pasta"]);
  });

  it("matches a full recompute exactly", () => {
    const amounts = [340, 454, 100, 42];
    for (const o of options) {
      const changed = [...amounts];
      changed[o.index] = amounts[o.index] * o.factor;
      const recomputed = servingMeal(build(changed), 4);
      expect(o.serving).toEqual({
        calories: recomputed.calories,
        protein_g: recomputed.protein_g,
      });
      expect(o.calories).toBe(
        recomputed.calories - servingMeal(pasta, 4).calories,
      );
    }
  });

  it("says what half the oil changes", () => {
    const halfOil = options.find((o) => o.index === 3 && o.factor === 0.5)!;
    expect(halfOil.calories).toBe(-46); // 21 g of oil ÷ 4 servings
    expect(halfOil.protein_g).toBe(0);
  });
});

describe("withLighterLine", () => {
  it("changes only that line", () => {
    const lighter = withLighterLine(pasta, 2, 0.5)!;
    expect(lighter[2]).toMatchObject({ amount: 50, calories: 210 });
    expect(lighter[0]).toBe(pasta[0]);
    expect(withLighterLine(pasta, 4, 0.5)).toBeNull(); // skipped line
    expect(withLighterLine(pasta, 9, 0.5)).toBeNull();
  });
});

describe("leversText", () => {
  it("uses neutral wording", () => {
    const text = leversText(contributors(pasta, 4), lighterOptions(pasta, 4));
    expect(text).toContain("Biggest contributors (per serving):");
    expect(text).toContain("- Olive oil: 93 kcal");
    expect(text).toContain("Half the olive oil: −46 kcal, 0 g protein");
    expect(text).not.toMatch(/too much|bad|cut back|excess/i);
  });
});

describe("lighterPhrase", () => {
  it("reads naturally", () => {
    expect(lighterPhrase(0.5, "Parmesan")).toBe("Half the parmesan");
    expect(lighterPhrase(0.75, "Parmesan")).toBe(
      "Three-quarters of the parmesan",
    );
  });
});
