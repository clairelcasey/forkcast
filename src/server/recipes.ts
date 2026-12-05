import "server-only";
import { mealItemsSchema } from "@/lib/meals/item-schema";
import { mealMatchKey } from "@/lib/meals/normalize";
import {
  recipeFromSavedMeal,
  type HomeMealRecipe,
} from "@/lib/recipes/from-saved-meal";
import {
  servingMeal,
  storedIngredientsSchema,
  storedSteps,
  type StoredIngredient,
} from "@/lib/recipes/recipe";
import { recipeView, type RecipeView } from "@/lib/recipes/view";
import { pictureSource, type PictureSource } from "@/lib/meals/picture";
import { createClient } from "@/lib/supabase/server";

// Recipes (issue #56). Every query runs as the user under RLS (no service
// role); save_recipe writes the recipe and its saved meal in one transaction.

export type RecipeSummary = {
  recipe_id: string;
  title: string;
  source_url: string | null;
  servings: number;
  per_serving: { calories: number; protein_g: number } | null;
  saved_meal_id: string | null;
  nickname: string | null;
  /** Picture source (issue #31): upload or the recipe page's picture. */
  picture: PictureSource | null;
};

const COLUMNS =
  "id, title, source_url, yield_text, servings, ingredients, notes, steps, updated_at, image_url";

async function activeMeals(recipeIds: string[]) {
  if (recipeIds.length === 0) return new Map();
  const supabase = await createClient();
  const { data } = await supabase
    .from("saved_meals")
    .select("id, recipe_id, nickname, calories, protein_g, photo_path")
    .in("recipe_id", recipeIds)
    .is("superseded_by", null)
    .eq("archived", false);
  return new Map((data ?? []).map((m) => [m.recipe_id!, m]));
}

/** The user's recipes, by title (only `ids` when given). */
export async function listRecipes(
  userId: string,
  ids?: string[],
): Promise<RecipeSummary[]> {
  if (ids?.length === 0) return [];
  const supabase = await createClient();
  let query = supabase
    .from("recipes")
    .select("id, title, source_url, servings, image_url")
    .eq("user_id", userId)
    .eq("archived", false);
  if (ids) query = query.in("id", ids);
  const { data, error } = await query.order("title");
  if (error) throw new Error(`recipes: ${error.code}`);
  const meals = await activeMeals((data ?? []).map((r) => r.id));
  return (data ?? []).map((r) => {
    const meal = meals.get(r.id);
    return {
      recipe_id: r.id,
      title: r.title,
      source_url: r.source_url,
      servings: Number(r.servings),
      per_serving: meal
        ? { calories: Number(meal.calories), protein_g: Number(meal.protein_g) }
        : null,
      saved_meal_id: meal?.id ?? null,
      nickname: meal?.nickname ?? null,
      picture: pictureSource({
        photoPath: meal?.photo_path ?? null,
        recipeImageUrl: r.image_url,
      }),
    };
  });
}

export type StoredRecipe = {
  id: string;
  title: string;
  source_url: string | null;
  yield_text: string | null;
  servings: number;
  ingredients: StoredIngredient[];
  notes: string | null;
  /** Cooking steps (#74), private to the user; empty when none. */
  steps: string[];
  saved_meal_id: string | null;
  nickname: string | null;
  image_url: string | null;
  /** The saved meal's upload, if any (wins over image_url). */
  photo_path: string | null;
};

/** One of the user's recipes, or null (not theirs, or its lines don't validate). */
export async function getRecipe(
  userId: string,
  id: string,
): Promise<StoredRecipe | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("recipes")
    .select(COLUMNS)
    .eq("user_id", userId)
    .eq("id", id)
    .eq("archived", false)
    .maybeSingle();
  if (!data) return null;
  const ingredients = storedIngredientsSchema.safeParse(data.ingredients);
  if (!ingredients.success) return null;
  const meal = (await activeMeals([data.id])).get(data.id);
  return {
    id: data.id,
    title: data.title,
    source_url: data.source_url,
    yield_text: data.yield_text,
    servings: Number(data.servings),
    ingredients: ingredients.data,
    notes: data.notes,
    steps: storedSteps(data.steps),
    saved_meal_id: meal?.id ?? null,
    nickname: meal?.nickname ?? null,
    image_url: data.image_url,
    photo_path: meal?.photo_path ?? null,
  };
}

export const viewOf = (r: StoredRecipe): RecipeView => recipeView(r);

/**
 * Sets the recipe page's picture link (issue #31). Only the link is kept;
 * Forkcast never fetches recipe pages.
 */
export async function setRecipeImageUrl(
  userId: string,
  recipeId: string,
  imageUrl: string,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("recipes")
    .update({ image_url: imageUrl })
    .eq("id", recipeId)
    .eq("user_id", userId);
  if (error) throw new Error(`recipe image: ${error.code}`);
}

export type SaveRecipeResult =
  | { ok: true; recipe_id: string; saved_meal_id: string }
  | { ok: false; reason: "not_found" | "name_taken" };

/**
 * Saves a recipe (new when `id` is null) and its per-serving saved meal.
 * `nickname` undefined keeps the current one.
 */
export async function saveRecipe(r: {
  id: string | null;
  title: string;
  source_url: string | null;
  yield_text: string | null;
  servings: number;
  ingredients: StoredIngredient[];
  notes: string | null;
  nickname?: string;
  /** Undefined keeps the recipe's current steps; [] clears them. */
  steps?: string[];
}): Promise<SaveRecipeResult> {
  const serving = servingMeal(r.ingredients, r.servings);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_recipe", {
    p_recipe_id: r.id as string,
    p_title: r.title,
    p_source_url: r.source_url as string,
    p_yield_text: r.yield_text as string,
    p_servings: r.servings,
    p_ingredients: r.ingredients,
    p_notes: r.notes as string,
    p_match_key: mealMatchKey(r.title),
    p_nickname: (r.nickname ?? null) as string,
    p_items: serving.items,
    p_calories: serving.calories,
    p_protein_g: serving.protein_g,
    ...(r.steps ? { p_steps: r.steps } : {}),
  });
  // 23505: another active saved meal already has this name or nickname.
  if (error?.code === "23505") return { ok: false, reason: "name_taken" };
  if (error) throw new Error(`save_recipe: ${error.code}`);
  const ids = data as { recipe_id: string; saved_meal_id: string } | null;
  if (!ids) return { ok: false, reason: "not_found" };
  return { ok: true, ...ids };
}

/**
 * Home-cooked saved meals (#47) that have no recipe page yet: active, not
 * linked to a recipe, and every item a "1/N of …" share of a whole recipe.
 */
export async function homeMealCandidates(
  userId: string,
): Promise<HomeMealRecipe[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("saved_meals")
    .select("id, name, items")
    .eq("user_id", userId)
    .is("recipe_id", null)
    .is("superseded_by", null)
    .eq("archived", false);
  if (error) throw new Error(`saved_meals: ${error.code}`);
  return (data ?? []).flatMap((m) => {
    const items = mealItemsSchema.safeParse(m.items);
    if (!items.success) return [];
    const r = recipeFromSavedMeal({
      id: m.id,
      name: m.name,
      items: items.data,
    });
    return r ? [r] : [];
  });
}

/** Adds a recipe page for each candidate; its saved meal is adopted. */
export async function addHomeMealRecipes(
  userId: string,
): Promise<{ added: number; failed: number }> {
  const candidates = await homeMealCandidates(userId);
  let added = 0;
  let failed = 0;
  for (const c of candidates) {
    const saved = await saveRecipe({
      id: null,
      title: c.title,
      source_url: null,
      yield_text: null,
      servings: c.servings,
      ingredients: c.ingredients,
      notes: null,
    });
    if (saved.ok) added += 1;
    else failed += 1;
  }
  return { added, failed };
}
