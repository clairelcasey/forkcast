"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { factorLabel, withLighterLine } from "@/lib/recipes/levers";
import { MAX_INGREDIENTS, MAX_SERVINGS } from "@/lib/recipes/recipe";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { addHomeMealRecipes, getRecipe, saveRecipe } from "@/server/recipes";

const schema = z.object({
  id: z.uuid(),
  servings: z.number().positive().max(MAX_SERVINGS),
});

/**
 * New servings for a recipe: plain math, no AI. Its saved meal gets a new
 * version, so earlier logs keep their numbers.
 */
export async function changeServings(
  id: string,
  servings: number,
): Promise<{ error?: string }> {
  const parsed = schema.safeParse({ id, servings });
  if (!parsed.success)
    return { error: `Enter a number of servings up to ${MAX_SERVINGS}.` };
  const user = await getCurrentUser();
  if (!user) return { error: "Sign in again to save." };
  // Runs as the user under RLS (no service role).
  const recipe = await getRecipe(user.id, parsed.data.id);
  if (!recipe) return { error: "That recipe isn't there anymore." };
  if (recipe.servings === parsed.data.servings) return {};
  const saved = await saveRecipe({
    ...recipe,
    servings: parsed.data.servings,
    nickname: undefined,
  });
  if (!saved.ok) return { error: "Couldn't save. Try again." };
  refresh();
  return {};
}

const lighterSchema = z.object({
  id: z.uuid(),
  index: z
    .number()
    .int()
    .min(0)
    .max(MAX_INGREDIENTS - 1),
  factor: z.union([z.literal(0.5), z.literal(0.75)]),
});

/**
 * Saves a lighter version (issue #57): one line's amount × factor, numbers
 * recomputed from its stored entry. The saved meal gets a new version, so
 * earlier logs keep their numbers.
 */
export async function saveLighterVersion(
  id: string,
  index: number,
  factor: number,
): Promise<{ error?: string }> {
  const parsed = lighterSchema.safeParse({ id, index, factor });
  if (!parsed.success) return { error: "Couldn't save. Try again." };
  const user = await getCurrentUser();
  if (!user) return { error: "Sign in again to save." };
  const recipe = await getRecipe(user.id, parsed.data.id);
  if (!recipe) return { error: "That recipe isn't there anymore." };
  const lighter = withLighterLine(
    recipe.ingredients,
    parsed.data.index,
    parsed.data.factor,
  );
  if (!lighter) return { error: "Couldn't save. Try again." };
  const word = factorLabel(parsed.data.factor).toLowerCase(); // "half"
  const changed = lighter[parsed.data.index];
  lighter[parsed.data.index] = {
    ...changed,
    line: `${changed.line} (${word})`.slice(0, 200),
  };
  const saved = await saveRecipe({
    ...recipe,
    ingredients: lighter,
    nickname: undefined,
  });
  if (!saved.ok) return { error: "Couldn't save. Try again." };
  refresh();
  return {};
}

/**
 * Recipe pages for home-cooked saved meals made before recipes existed
 * (#47). Plain code from the meals' own entries; runs as the user.
 */
export async function addRecipePages(): Promise<{ error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { error: "Sign in again to save." };
  const { failed } = await addHomeMealRecipes(user.id);
  refresh();
  return failed ? { error: "Some meals couldn't be added. Try again." } : {};
}

const unitsSchema = z.enum(["metric", "original"]);

/** How recipe amounts are shown (#74): grams first, or the recipe's units. */
export async function setRecipeUnits(
  units: string,
): Promise<{ error?: string }> {
  const parsed = unitsSchema.safeParse(units);
  if (!parsed.success) return { error: "Couldn't save. Try again." };
  const user = await getCurrentUser();
  if (!user) return { error: "Sign in again to save." };
  const supabase = await createClient();
  // The user's own profile row, under RLS.
  const { error } = await supabase
    .from("profiles")
    .update({ recipe_units: parsed.data })
    .eq("user_id", user.id);
  return error ? { error: "Couldn't save. Try again." } : {};
}
