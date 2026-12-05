// How a recipe is shown to Claude (connector) and in the app. Plain code.

import { recipeTotals, servingMeal, type StoredIngredient } from "./recipe";

export type RecipeLine = {
  line: string;
  name: string;
  /** "USDA: Rice, white, cooked", "package label", or "skipped: to taste". */
  from: string;
  /** For the whole recipe; null when skipped. */
  calories: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  /** Share that ends up in the dish, when less than all of it. */
  kept: number | null;
};

export type RecipeView = {
  recipe_id: string | null;
  title: string;
  source_url: string | null;
  yield_text: string | null;
  servings: number;
  per_serving: { calories: number; protein_g: number };
  whole_recipe: ReturnType<typeof recipeTotals>;
  ingredients: RecipeLine[];
  notes: string | null;
  /** Cooking steps as written (#74); empty when none were saved. */
  steps: string[];
  /** The saved meal to log a serving with (log_saved_meal). */
  saved_meal_id: string | null;
  nickname: string | null;
};

export function recipeLines(ingredients: StoredIngredient[]): RecipeLine[] {
  return ingredients.map((i) =>
    i.status === "skipped"
      ? {
          line: i.line,
          name: i.name,
          from: `skipped: ${i.reason}`,
          calories: null,
          protein_g: null,
          carbs_g: null,
          fat_g: null,
          kept: null,
        }
      : {
          line: i.line,
          name: i.name,
          from: i.food
            ? `USDA: ${i.food.brand ? `${i.food.name} (${i.food.brand})` : i.food.name}`
            : "package label",
          calories: Math.round(i.calories),
          protein_g: i.protein_g,
          carbs_g: i.carbs_g,
          fat_g: i.fat_g,
          kept: i.kept < 1 ? i.kept : null,
        },
  );
}

export function recipeView(r: {
  id: string | null;
  title: string;
  source_url: string | null;
  yield_text: string | null;
  servings: number;
  ingredients: StoredIngredient[];
  notes: string | null;
  steps?: string[];
  saved_meal_id: string | null;
  nickname: string | null;
}): RecipeView {
  const serving = servingMeal(r.ingredients, r.servings);
  return {
    recipe_id: r.id,
    title: r.title,
    source_url: r.source_url,
    yield_text: r.yield_text,
    servings: r.servings,
    per_serving: { calories: serving.calories, protein_g: serving.protein_g },
    whole_recipe: recipeTotals(r.ingredients),
    ingredients: recipeLines(r.ingredients),
    notes: r.notes,
    steps: r.steps ?? [],
    saved_meal_id: r.saved_meal_id,
    nickname: r.nickname,
  };
}

const n = (x: number | null) => (x === null ? "?" : String(x));

export function recipeText(v: RecipeView): string {
  const head = [
    `${v.title}${v.recipe_id ? ` (recipe ${v.recipe_id})` : " (preview, not saved)"}`,
    v.source_url ? `Link: ${v.source_url}` : null,
    `${v.servings} serving${v.servings === 1 ? "" : "s"}${v.yield_text ? ` (recipe says "${v.yield_text}")` : ""}: ${v.per_serving.calories} kcal, ${v.per_serving.protein_g} g protein per serving.`,
    `Whole recipe: ${v.whole_recipe.calories} kcal, ${v.whole_recipe.protein_g} g protein, ${v.whole_recipe.carbs_g} g carbs, ${v.whole_recipe.fat_g} g fat.`,
    v.nickname ? `Nickname: ${v.nickname}` : null,
    v.saved_meal_id
      ? `Log a serving with log_saved_meal ${v.saved_meal_id}.`
      : null,
  ].filter(Boolean);
  const lines = v.ingredients.map((l) =>
    l.calories === null
      ? `- ${l.line}: ${l.from}`
      : `- ${l.line} → ${l.from}${l.kept ? ` (${Math.round(l.kept * 100)}% kept)` : ""}: ${l.calories} kcal, ${n(l.protein_g)} g protein, ${n(l.carbs_g)} g carbs, ${n(l.fat_g)} g fat`,
  );
  return [
    ...head,
    "Ingredients (whole recipe):",
    ...lines,
    ...(v.notes ? [`Notes: ${v.notes}`] : []),
    ...(v.steps.length
      ? ["Steps:", ...v.steps.map((step, i) => `${i + 1}. ${step}`)]
      : []),
  ].join("\n");
}
