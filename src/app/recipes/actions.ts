"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { MAX_SERVINGS } from "@/lib/recipes/recipe";
import { getCurrentUser } from "@/lib/supabase/server";
import { getRecipe, saveRecipe } from "@/server/recipes";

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
