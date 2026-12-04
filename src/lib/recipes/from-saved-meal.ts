// Recipe pages for home-cooked saved meals made before recipes existed
// (issue #47 → #56). Those meals were built from whole recipes split into
// servings, so every item reads "½ of 14 oz package" and carries its USDA
// entry and per-serving amount. Plain code: the whole recipe is the serving
// × servings, and the numbers come from the same entries (rule 5).

import type { MealItem } from "@/lib/meals/item-schema";
import {
  MAX_SERVINGS,
  servingItems,
  storedIngredientsSchema,
  type StoredIngredient,
} from "./recipe";

const SHARE = /^(½|⅓|¼|1\/(\d+)) of (.+)$/;
const SYMBOLS: Record<string, number> = { "½": 2, "⅓": 3, "¼": 4 };

/** "½ of 3 tbsp" → { servings: 2, rest: "3 tbsp" }. */
export function shareOf(
  quantity: string,
): { servings: number; rest: string } | null {
  const m = SHARE.exec(quantity.trim());
  if (!m) return null;
  const servings = SYMBOLS[m[1]] ?? Number(m[2]);
  if (!Number.isInteger(servings) || servings < 2 || servings > MAX_SERVINGS)
    return null;
  return { servings, rest: m[3] };
}

const round1 = (x: number) => Math.round(x * 10) / 10;

export type SavedMealForRecipe = {
  id: string;
  name: string;
  items: MealItem[];
};

export type HomeMealRecipe = {
  saved_meal_id: string;
  title: string;
  servings: number;
  ingredients: StoredIngredient[];
};

/**
 * The recipe behind a home-cooked saved meal, or null when the meal doesn't
 * look like one (every item must be "1/N of …" with the same N, and each
 * item has its USDA entry or is a whole-portion label item).
 */
export function recipeFromSavedMeal(
  meal: SavedMealForRecipe,
): HomeMealRecipe | null {
  if (meal.items.length < 2) return null;
  const shares = meal.items.map((i) => shareOf(i.quantity));
  if (shares.some((s) => s === null)) return null;
  const servings = shares[0]!.servings;
  if (shares.some((s) => s!.servings !== servings)) return null;
  if (meal.items.some((i) => i.portion !== 1)) return null;

  const ingredients: StoredIngredient[] = meal.items.map((item, k) => {
    // "14 oz package" + "Extra-firm tofu", as a recipe would list it.
    const line = `${shares[k]!.rest} ${item.name}`.slice(0, 200);
    if (item.food && item.amount !== undefined) {
      const amount = round1(item.amount * servings);
      const f = amount / item.food.basis.amount;
      return {
        line,
        name: item.name,
        status: "matched",
        food: item.food,
        amount,
        unit: item.food.basis.unit,
        kept: 1,
        calories: round1(item.food.calories * f),
        protein_g: round1(item.food.protein_g * f),
        carbs_g:
          item.food.carbs_g === null ? null : round1(item.food.carbs_g * f),
        fat_g: item.food.fat_g === null ? null : round1(item.food.fat_g * f),
      };
    }
    // Package-label numbers, kept per serving of the dish.
    return {
      line,
      name: item.name,
      status: "matched",
      food: null,
      label: {
        per: 1,
        unit: "serving",
        calories: item.calories,
        protein_g: item.protein_g,
        carbs_g: null,
        fat_g: null,
      },
      amount: servings,
      unit: "serving",
      kept: 1,
      calories: round1(item.calories * servings),
      protein_g: round1(item.protein_g * servings),
      carbs_g: null,
      fat_g: null,
    };
  });

  const checked = storedIngredientsSchema.safeParse(ingredients);
  if (!checked.success) return null;
  return {
    saved_meal_id: meal.id,
    title: meal.name,
    servings,
    ingredients: checked.data,
  };
}

/** True when a serving of the recipe is the saved meal, number for number. */
export function sameServing(r: HomeMealRecipe, items: MealItem[]): boolean {
  const serving = servingItems(r.ingredients, r.servings);
  return (
    serving.length === items.length &&
    serving.every(
      (s, k) =>
        s.calories === items[k].calories && s.protein_g === items[k].protein_g,
    )
  );
}
