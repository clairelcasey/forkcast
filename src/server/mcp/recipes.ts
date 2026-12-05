import "server-only";
import {
  buildIngredients,
  cleanSourceUrl,
  recipeStepsSchema,
  usdaId,
  type RecipeIngredientInput,
} from "@/lib/recipes/recipe";
import { recipeText, recipeView } from "@/lib/recipes/view";
import { contributors, leversText, lighterOptions } from "@/lib/recipes/levers";
import { storedEntry } from "@/lib/connector/log-meal";
import type { DbClient } from "@/lib/supabase/server";
import { getFoods, NutritionSearchError } from "@/server/nutrition";
import type { FoodEntry } from "@/server/nutrition/types";
import {
  getRecipe,
  listRecipes,
  saveRecipe,
  setRecipeImageUrl,
  viewOf,
} from "@/server/recipes";
import { cleanImageUrl } from "@/lib/meals/picture";
import { nicknameTaken } from "@/server/saved-meals";
import { mealMatchKey } from "@/lib/meals/normalize";
import { ToolError, type ToolAnswer } from "./run-tool";

export type RecipeInput = {
  title: string;
  source_url?: string;
  image_url?: string;
  yield_text?: string;
  servings: number;
  ingredients: RecipeIngredientInput[];
  notes?: string;
  /** Cooking steps as written (#74); undefined keeps the saved ones. */
  steps?: string[];
};

/** Steps cleaned up (numbering removed) and checked against the limits. */
function checkedSteps(raw: string[] | undefined): string[] | undefined {
  if (raw === undefined) return undefined;
  const parsed = recipeStepsSchema.safeParse(raw);
  if (!parsed.success)
    throw new ToolError(
      "The steps are too long to save. Shorten them or leave them out.",
      "bad_steps",
    );
  return parsed.data;
}

/** Looks every entry up again in USDA and computes the lines (rule 5). */
async function checkedIngredients(inputs: RecipeIngredientInput[]) {
  const ids = inputs
    .map((i) => (i.food_id ? usdaId(i.food_id) : null))
    .filter((id): id is string => id !== null);
  const details = ids.length
    ? await getFoods(ids).catch((err) => {
        if (err instanceof NutritionSearchError)
          throw new ToolError(
            "The USDA database didn't answer. Try again in a minute.",
            "usda_unavailable",
          );
        throw err;
      })
    : [];
  const foods = new Map<string, FoodEntry>(
    details.map((d) => [`${d.provider}:${d.providerId}`, storedEntry(d)]),
  );
  // Household measures are kept per line for showing grams (#74), never
  // for the numbers.
  const portions = new Map(
    details.map((d) => [
      `${d.provider}:${d.providerId}`,
      d.portions.map((p) => ({ label: p.label.slice(0, 120), grams: p.grams })),
    ]),
  );
  const built = buildIngredients(inputs, foods, portions);
  if (!built.ok)
    throw new ToolError(
      `Nothing was saved. ${built.problems.join(" ")}`,
      "bad_ingredients",
    );
  return built.ingredients;
}

function imageUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  const url = cleanImageUrl(raw);
  if (!url)
    throw new ToolError(
      "The picture link must be an https address.",
      "bad_image_url",
    );
  return url;
}

function sourceUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  const url = cleanSourceUrl(raw);
  if (!url)
    throw new ToolError("The recipe link must be an https address.", "bad_url");
  return url;
}

/** The whole recipe's lines and a serving's numbers, without saving. */
export async function previewRecipeTool(
  input: RecipeInput,
): Promise<ToolAnswer> {
  const ingredients = await checkedIngredients(input.ingredients);
  const view = recipeView({
    id: null,
    title: input.title,
    source_url: sourceUrl(input.source_url),
    yield_text: input.yield_text ?? null,
    servings: input.servings,
    ingredients,
    notes: input.notes ?? null,
    steps: checkedSteps(input.steps),
    saved_meal_id: null,
    nickname: null,
  });
  return { data: { ...view }, text: recipeText(view) };
}

export async function saveRecipeTool(
  db: DbClient,
  userId: string,
  input: RecipeInput & { recipe_id?: string; nickname?: string },
): Promise<ToolAnswer> {
  const ingredients = await checkedIngredients(input.ingredients);
  const steps = checkedSteps(input.steps);
  const picture = imageUrl(input.image_url);
  const existing = input.recipe_id
    ? await getRecipe(userId, input.recipe_id)
    : null;
  if (input.recipe_id && !existing)
    throw new ToolError(
      "That recipe isn't there. Check list_recipes.",
      "not_found",
    );
  if (
    input.nickname &&
    (await nicknameTaken(
      userId,
      input.nickname,
      mealMatchKey(input.title),
      existing?.saved_meal_id ?? undefined,
    ))
  ) {
    throw new ToolError(
      `"${input.nickname}" is already a nickname for another meal.`,
      "nickname_taken",
    );
  }
  const saved = await saveRecipe({
    id: input.recipe_id ?? null,
    title: input.title,
    source_url: sourceUrl(input.source_url),
    yield_text: input.yield_text ?? null,
    servings: input.servings,
    ingredients,
    notes: input.notes ?? null,
    nickname: input.nickname,
    steps,
  });
  if (!saved.ok)
    throw new ToolError(
      saved.reason === "name_taken"
        ? "Another saved meal already has that name or nickname. Pick another title or nickname."
        : "That recipe isn't there. Check list_recipes.",
      saved.reason,
    );
  // Only the link; Forkcast never fetches it (issue #31).
  if (picture) await setRecipeImageUrl(userId, saved.recipe_id, picture);
  return getRecipeTool(db, userId, saved.recipe_id, "Saved. ");
}

export async function listRecipesTool(userId: string): Promise<ToolAnswer> {
  const recipes = await listRecipes(userId);
  const text = recipes.length
    ? recipes
        .map(
          (r) =>
            `${r.recipe_id} ${r.title}${r.nickname ? ` (nickname "${r.nickname}")` : ""}: ${r.servings} servings` +
            (r.per_serving
              ? `, ${r.per_serving.calories} kcal and ${r.per_serving.protein_g} g protein each`
              : ""),
        )
        .join("\n")
    : "No recipes yet.";
  // Picture sources stay in the app.
  return {
    data: {
      recipes: recipes.map((r) => ({
        recipe_id: r.recipe_id,
        title: r.title,
        source_url: r.source_url,
        servings: r.servings,
        per_serving: r.per_serving,
        saved_meal_id: r.saved_meal_id,
        nickname: r.nickname,
      })),
    },
    text,
  };
}

export async function getRecipeTool(
  _db: DbClient,
  userId: string,
  id: string,
  prefix = "",
): Promise<ToolAnswer> {
  const recipe = await getRecipe(userId, id);
  if (!recipe)
    throw new ToolError(
      "That recipe isn't there. Check list_recipes.",
      "not_found",
    );
  const view = viewOf(recipe);
  // Where to trim (#57): plain code over the stored per-line numbers.
  const tops = contributors(recipe.ingredients, recipe.servings);
  const options = lighterOptions(recipe.ingredients, recipe.servings);
  const levers = leversText(tops, options);
  return {
    data: {
      ...view,
      where_to_trim: {
        biggest_contributors: tops,
        lighter_options: options.map((o) => ({
          ...o,
          name: recipe.ingredients[o.index].name,
        })),
      },
    },
    text: prefix + recipeText(view) + (levers ? `\n\n${levers}` : ""),
  };
}

/** New servings: a new saved-meal version, so old logs keep their numbers. */
export async function updateRecipeServingsTool(
  db: DbClient,
  userId: string,
  input: { recipe_id: string; servings: number },
): Promise<ToolAnswer> {
  const recipe = await getRecipe(userId, input.recipe_id);
  if (!recipe)
    throw new ToolError(
      "That recipe isn't there. Check list_recipes.",
      "not_found",
    );
  const saved = await saveRecipe({
    ...recipe,
    servings: input.servings,
    nickname: undefined,
  });
  if (!saved.ok)
    throw new ToolError("Couldn't update the recipe.", saved.reason);
  return getRecipeTool(db, userId, recipe.id, "Updated. ");
}
