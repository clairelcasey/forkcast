import "server-only";
import { cacheLife } from "next/cache";
import { idsMissingPortions } from "@/lib/recipes/cooking";
import type { StoredIngredient } from "@/lib/recipes/recipe";
import { getFoods, type FoodPortion } from "@/server/nutrition";

/**
 * USDA household measures by id. Public reference data (no user data in the
 * key or the answer), so it's cached across requests.
 */
async function measuresById(
  ids: string[],
): Promise<Record<string, FoodPortion[]>> {
  "use cache";
  cacheLife("weeks");
  const details = await getFoods(ids);
  return Object.fromEntries(details.map((d) => [d.providerId, d.portions]));
}

/**
 * Measures for lines saved before recipes stored them (#74). Best effort:
 * when USDA doesn't answer, those lines show volumes in ml.
 */
export async function missingMeasures(
  ingredients: StoredIngredient[],
): Promise<Record<string, FoodPortion[]>> {
  const ids = idsMissingPortions(ingredients);
  if (ids.length === 0) return {};
  try {
    return await measuresById(ids);
  } catch {
    return {};
  }
}
