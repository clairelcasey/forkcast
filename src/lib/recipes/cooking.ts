// The recipe page's ingredient list (issue #74): stored lines → what the
// cooking view needs, in plain code. Amounts are shown with `displayLine`
// (units.ts); nutrition per serving stays the existing math (recipe.ts).

import type { FoodPortion } from "@/server/nutrition/types";
import type { StoredIngredient } from "./recipe";

/** Batch sizes offered on the page. */
export const BATCH_FACTORS = [0.5, 1, 2] as const;
export type BatchFactor = (typeof BATCH_FACTORS)[number];

export const batchLabel = (f: number) => (f === 0.5 ? "×½" : `×${f}`);

/** Suffixes added by "Save as the recipe" (levers.ts), and their factors. */
const LIGHTER_SUFFIX = /\s*\((half|three-quarters)\)\s*$/i;

/**
 * A line saved as a lighter version keeps its text plus "(half)" or
 * "(three-quarters)", possibly more than once. Returns the text without
 * them and the factor they add up to, so amounts show what goes in the pot.
 */
export function lighterScale(line: string): { text: string; factor: number } {
  let text = line;
  let factor = 1;
  for (let m = LIGHTER_SUFFIX.exec(text); m; m = LIGHTER_SUFFIX.exec(text)) {
    factor *= m[1].toLowerCase() === "half" ? 0.5 : 0.75;
    text = text.slice(0, m.index);
  }
  return { text: text.trim() || line, factor };
}

export type CookingLine = {
  /** The recipe's line without lighter suffixes. */
  text: string;
  /** Lighter-version factor already saved for this line (1 when none). */
  factor: number;
  /** USDA household measures; empty when none are known. */
  portions: FoodPortion[];
  /** Whole recipe as saved; null for skipped lines. */
  calories: number | null;
  protein_g: number | null;
  /** Share that ends up in the dish, when less than all of it. */
  kept: number | null;
  /** Why a line isn't counted ("to taste"); null when it is. */
  skipped: string | null;
};

/** USDA ids of matched lines that have no stored measures yet. */
export function idsMissingPortions(ingredients: StoredIngredient[]): string[] {
  const ids = ingredients.flatMap((i) =>
    i.status === "matched" &&
    i.food?.provider === "usda" &&
    i.portions === undefined
      ? [i.food.providerId]
      : [],
  );
  return [...new Set(ids)].sort();
}

/**
 * The page's lines. `fetched` fills in measures for recipes saved before
 * they were stored (by USDA id).
 */
export function cookingLines(
  ingredients: StoredIngredient[],
  fetched: Record<string, FoodPortion[]> = {},
): CookingLine[] {
  return ingredients.map((i) => {
    const { text, factor } = lighterScale(i.line);
    if (i.status === "skipped")
      return {
        text,
        factor,
        portions: [],
        calories: null,
        protein_g: null,
        kept: null,
        skipped: i.reason,
      };
    const portions =
      i.portions ??
      (i.food?.provider === "usda" ? fetched[i.food.providerId] : undefined) ??
      [];
    return {
      text,
      factor,
      portions,
      calories: Math.round(i.calories),
      protein_g: i.protein_g,
      kept: i.kept < 1 ? i.kept : null,
      skipped: null,
    };
  });
}
