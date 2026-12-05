import { describe, expect, it } from "vitest";
import type { StoredIngredient } from "./recipe";
import { recipeText, recipeView } from "./view";

// Made-up recipe (rule 8).
const ingredients: StoredIngredient[] = [
  {
    line: "2 tbsp oil",
    name: "Oil",
    status: "matched",
    food: {
      provider: "usda",
      providerId: "2",
      name: "Oil, olive",
      brand: null,
      basis: { amount: 100, unit: "g" },
      calories: 884,
      protein_g: 0,
      carbs_g: 0,
      fat_g: 100,
      serving: null,
      kind: "SR Legacy",
    },
    amount: 28,
    unit: "g",
    kept: 0.5,
    calories: 123.8,
    protein_g: 0,
    carbs_g: 0,
    fat_g: 14,
  },
  { line: "salt", name: "Salt", status: "skipped", reason: "to taste" },
];

const view = recipeView({
  id: "r1",
  title: "Oily thing",
  source_url: "https://example.com/r",
  yield_text: "2 servings",
  servings: 2,
  ingredients,
  notes: "Less oil.",
  saved_meal_id: "m1",
  nickname: null,
});

describe("recipeView", () => {
  it("has per-serving and whole-recipe numbers", () => {
    expect(view.per_serving).toEqual({ calories: 62, protein_g: 0 });
    expect(view.whole_recipe.calories).toBe(124);
    expect(view.ingredients[0]).toMatchObject({
      from: "USDA: Oil, olive",
      kept: 0.5,
    });
    expect(view.ingredients[1]).toMatchObject({
      from: "skipped: to taste",
      calories: null,
    });
  });

  it("writes a text version with the entry for each line", () => {
    const text = recipeText(view);
    expect(text).toContain(
      "2 tbsp oil → USDA: Oil, olive (50% kept): 124 kcal",
    );
    expect(text).toContain("Log a serving with log_saved_meal m1.");
    expect(text).toContain("Notes: Less oil.");
    expect(recipeText({ ...view, recipe_id: null })).toContain(
      "(preview, not saved)",
    );
  });

  it("lists steps when there are some", () => {
    expect(view.steps).toEqual([]);
    expect(recipeText(view)).not.toContain("Steps:");
    const withSteps = recipeView({
      id: "r1",
      title: "Oily thing",
      source_url: "https://example.com/r",
      yield_text: null,
      servings: 2,
      ingredients,
      notes: null,
      steps: ["Heat the oil.", "Add the salt."],
      saved_meal_id: "m1",
      nickname: null,
    });
    expect(recipeText(withSteps)).toContain(
      "Steps:\n1. Heat the oil.\n2. Add the salt.",
    );
  });
});
