// Recipes (issue #56): whole-recipe ingredients → stored per-line numbers and
// a per-serving saved meal. Plain code; every number comes from a USDA entry
// (or printed label numbers) × amount (CLAUDE.md rule 5). Stored: the link,
// title, yield, ingredient lines, the user's notes and, from #74, the cooking
// steps, kept privately for the user's own cooking view (RLS; never in the
// demo account, seed data or the repo).

import { z } from "zod";
import { labelProblem } from "@/lib/connector/label";
import type { MealItem } from "@/lib/meals/item-schema";
import { mealTotals } from "@/lib/meals/meal-math";
import { foodEntrySchema } from "@/server/nutrition/schema";
import type { FoodEntry, FoodPortion } from "@/server/nutrition/types";

export const MAX_INGREDIENTS = 30;
/** A saved meal holds at most 20 items. */
export const MAX_USED_INGREDIENTS = 20;
export const MAX_SERVINGS = 24;
/** Whole-recipe amount of one ingredient (10 kg catches unit mistakes). */
export const MAX_RECIPE_AMOUNT = 10000;

const round1 = (x: number) => Math.round(x * 10) / 10;

/** Lines that may be left out with a reason; everything else needs numbers. */
const SKIPPABLE =
  /\b(salt|water|ice|black pepper|pepper to taste|to taste|optional|for serving|garnish)\b/i;

export const isSkippable = (line: string) => SKIPPABLE.test(line);

// ---------------------------------------------------------------------------
// Steps (recipes.steps jsonb, #74): one string per step, as written

export const MAX_STEPS = 60;
export const MAX_STEP_LENGTH = 1500;
/** Under the column's 30,000-byte check (Postgres adds a space per step). */
export const MAX_STEPS_BYTES = 29000;

/** "1. Heat the oven" → "Heat the oven": the app numbers steps itself. */
const stripNumber = (step: string) =>
  step.replace(/^\s*(?:step\s*)?\d{1,2}\s*[.):-]\s+/i, "").trim();

export const recipeStepsSchema = z
  .array(z.string().trim().min(1).max(MAX_STEP_LENGTH).transform(stripNumber))
  .max(MAX_STEPS)
  .transform((steps) => steps.filter((s) => s.length > 0))
  .refine(
    (steps) =>
      new TextEncoder().encode(JSON.stringify(steps)).length <= MAX_STEPS_BYTES,
    { message: "The steps are too long to save." },
  );

/** Stored steps, or none when missing, empty or malformed. */
export function storedSteps(raw: unknown): string[] {
  const parsed = recipeStepsSchema.safeParse(raw ?? []);
  return parsed.success ? parsed.data : [];
}

// ---------------------------------------------------------------------------
// Stored ingredients (recipes.ingredients jsonb)

const macrosSchema = {
  calories: z.number().min(0).max(50000),
  protein_g: z.number().min(0).max(5000),
  carbs_g: z.number().min(0).max(5000).nullable(),
  fat_g: z.number().min(0).max(5000).nullable(),
};

const lineFields = {
  /** The recipe's line as written, e.g. "2 tbsp olive oil". */
  line: z.string().trim().min(1).max(200),
  /** Short name shown in lists, e.g. "Olive oil". */
  name: z.string().trim().min(1).max(120),
};

/** Per-label numbers, as printed, for packaged foods USDA doesn't have. */
const labelSchema = z.object({
  /** The label's serving in g or ml, e.g. 28 for "1 oz (28 g)". */
  per: z.number().positive().max(3000),
  unit: z.enum(["g", "ml"]),
  calories: z.number().min(0).max(2500),
  protein_g: z.number().min(0).max(200),
  carbs_g: z.number().min(0).max(400),
  fat_g: z.number().min(0).max(250),
});

/**
 * A label as stored. Lines carried over from a home-cooked saved meal (#47)
 * only have per-serving calories and protein: `unit` "serving" (one serving
 * of the dish) and no carbs or fat.
 */
const storedLabelSchema = labelSchema.extend({
  unit: z.enum(["g", "ml", "serving"]),
  carbs_g: labelSchema.shape.carbs_g.nullable(),
  fat_g: labelSchema.shape.fat_g.nullable(),
});

export type StoredLabel = z.infer<typeof storedLabelSchema>;

/** USDA household measures ("1 tbsp" = 13.5 g), for showing grams (#74). */
export const MAX_PORTIONS = 20;
const portionsSchema = z
  .array(
    z.object({
      label: z.string().trim().min(1).max(120),
      grams: z.number().positive().max(10000),
    }),
  )
  .max(MAX_PORTIONS);

export const storedIngredientSchema = z.discriminatedUnion("status", [
  z.object({
    ...lineFields,
    status: z.literal("matched"),
    food: foodEntrySchema.nullable(),
    label: storedLabelSchema.optional(),
    /**
     * The entry's household measures, for showing the line in grams only;
     * never used for the numbers. Missing on recipes saved before #74.
     */
    portions: portionsSchema.optional(),
    /** Whole-recipe amount in the entry's unit. */
    amount: z.number().positive().max(MAX_RECIPE_AMOUNT),
    unit: z.enum(["g", "ml", "serving"]),
    /** Share that ends up in the dish (oil left in the pan): 0.05–1. */
    kept: z.number().min(0.05).max(1),
    /** For the whole recipe (amount × kept). */
    ...macrosSchema,
  }),
  z.object({
    ...lineFields,
    status: z.literal("skipped"),
    reason: z.string().trim().min(1).max(120),
  }),
]);

export type StoredIngredient = z.infer<typeof storedIngredientSchema>;
export type MatchedIngredient = Extract<
  StoredIngredient,
  { status: "matched" }
>;

export const storedIngredientsSchema = z
  .array(storedIngredientSchema)
  .min(1)
  .max(MAX_INGREDIENTS);

// ---------------------------------------------------------------------------
// Input from the connector (Claude picks entries and amounts, never numbers)

export const FOOD_ID = /^usda:(\d{1,10})$/;

export const recipeIngredientInputSchema = z.object({
  line: lineFields.line.describe(
    'The ingredient line as written in the recipe, e.g. "2 tbsp olive oil".',
  ),
  name: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .optional()
    .describe('Short display name, e.g. "Olive oil".'),
  food_id: z
    .string()
    .regex(FOOD_ID)
    .optional()
    .describe("An id from search_foods. Leave out only with skip or label."),
  amount: z
    .number()
    .positive()
    .max(MAX_RECIPE_AMOUNT)
    .optional()
    .describe(
      "Amount for the WHOLE recipe, in the entry's unit (g or ml). Match the entry to how it's measured: dry or cooked, raw or cooked.",
    ),
  unit: z.enum(["g", "ml"]).optional(),
  kept: z
    .number()
    .min(0.05)
    .max(1)
    .default(1)
    .describe(
      "Share that ends up in the dish, when the user says some is thrown out (oil left in the pan: e.g. 0.5). Ask; don't assume.",
    ),
  label: labelSchema
    .omit({ per: true, unit: true })
    .extend({
      serving_amount: z.number().positive().max(3000),
      serving_unit: z.enum(["g", "ml"]),
    })
    .optional()
    .describe(
      "Only for a packaged food USDA doesn't have: per-serving numbers exactly as printed on its label.",
    ),
  skip: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .optional()
    .describe(
      'Leave the line out, with a reason. Only for salt, water, ice, "to taste" or optional garnish.',
    ),
});

export type RecipeIngredientInput = z.infer<typeof recipeIngredientInputSchema>;

export function usdaId(foodId: string): string | null {
  return FOOD_ID.exec(foodId)?.[1] ?? null;
}

function linesMacros(
  per: {
    amount: number;
    calories: number;
    protein_g: number;
    carbs_g: number | null;
    fat_g: number | null;
  },
  amount: number,
) {
  const f = amount / per.amount;
  return {
    calories: round1(per.calories * f),
    protein_g: round1(per.protein_g * f),
    carbs_g: per.carbs_g === null ? null : round1(per.carbs_g * f),
    fat_g: per.fat_g === null ? null : round1(per.fat_g * f),
  };
}

const entryPer = (food: FoodEntry) => ({
  amount: food.basis.amount,
  calories: food.calories,
  protein_g: food.protein_g,
  carbs_g: food.carbs_g,
  fat_g: food.fat_g,
});

const labelPer = (l: StoredLabel) => ({
  amount: l.per,
  calories: l.calories,
  protein_g: l.protein_g,
  carbs_g: l.carbs_g,
  fat_g: l.fat_g,
});

/**
 * Stored ingredients from Claude's picks and the entries Forkcast looked up
 * (keyed "usda:<id>"). Refuses unmatched lines, unit mismatches, label
 * numbers that don't add up, and skips of anything but salt, water and the
 * like.
 */
export function buildIngredients(
  inputs: RecipeIngredientInput[],
  foods: Map<string, FoodEntry>,
  /** Household measures by the same keys, kept for display (#74). */
  portions: Map<string, FoodPortion[]> = new Map(),
):
  | { ok: true; ingredients: StoredIngredient[] }
  | { ok: false; problems: string[] } {
  const problems: string[] = [];
  const ingredients: StoredIngredient[] = [];
  for (const input of inputs) {
    const name = input.name ?? input.line;
    if (input.skip) {
      if (!isSkippable(input.line) && !isSkippable(input.skip)) {
        problems.push(
          `"${input.line}" can't be skipped: only salt, water, ice and "to taste" lines can. Find a USDA entry or ask the user.`,
        );
        continue;
      }
      ingredients.push({
        line: input.line,
        name,
        status: "skipped",
        reason: input.skip,
      });
      continue;
    }
    if (!input.amount || !input.unit) {
      problems.push(`"${input.line}": give the whole-recipe amount and unit.`);
      continue;
    }
    const used = input.amount * input.kept;
    if (input.label) {
      if (input.food_id) {
        problems.push(
          `"${input.line}": use a food_id or label numbers, not both.`,
        );
        continue;
      }
      const l = input.label;
      const problem = labelProblem({
        name,
        serving: `${l.serving_amount} ${l.serving_unit}`,
        calories: l.calories,
        protein_g: l.protein_g,
        carbs_g: l.carbs_g,
        fat_g: l.fat_g,
        servings_eaten: 1,
        from: "package",
      });
      if (problem) {
        problems.push(problem);
        continue;
      }
      if (l.serving_unit !== input.unit) {
        problems.push(
          `"${input.line}": the label serving is in ${l.serving_unit}, not ${input.unit}.`,
        );
        continue;
      }
      const label = {
        per: l.serving_amount,
        unit: l.serving_unit,
        calories: l.calories,
        protein_g: l.protein_g,
        carbs_g: l.carbs_g,
        fat_g: l.fat_g,
      };
      ingredients.push({
        line: input.line,
        name,
        status: "matched",
        food: null,
        label,
        amount: round1(input.amount),
        unit: input.unit,
        kept: input.kept,
        ...linesMacros(labelPer(label), used),
      });
      continue;
    }
    const food = input.food_id ? foods.get(input.food_id) : undefined;
    if (!food) {
      problems.push(
        input.food_id
          ? `"${input.line}": ${input.food_id} isn't in the database. Search again.`
          : `"${input.line}" has no USDA entry. Search for one, or ask the user.`,
      );
      continue;
    }
    if (food.basis.unit !== input.unit) {
      problems.push(
        `"${input.line}": ${food.name} is measured in ${food.basis.unit}, not ${input.unit}.`,
      );
      continue;
    }
    const measures = portions.get(input.food_id!) ?? [];
    ingredients.push({
      line: input.line,
      name,
      status: "matched",
      food,
      ...(measures.length ? { portions: measures.slice(0, MAX_PORTIONS) } : {}),
      amount: round1(input.amount),
      unit: input.unit,
      kept: input.kept,
      ...linesMacros(entryPer(food), used),
    });
  }
  const used = ingredients.filter((i) => i.status === "matched").length;
  if (used === 0 && problems.length === 0)
    problems.push("Every line is skipped.");
  if (used > MAX_USED_INGREDIENTS)
    problems.push(`At most ${MAX_USED_INGREDIENTS} ingredients with numbers.`);
  return problems.length ? { ok: false, problems } : { ok: true, ingredients };
}

/**
 * A matched line with its amount × `factor`, numbers recomputed from the same
 * entry (or label). The line text is kept; `factor` 0.5 halves it.
 */
export function rescaleLine(
  ing: MatchedIngredient,
  factor: number,
): MatchedIngredient {
  const amount = round1(ing.amount * factor);
  const per = ing.food ? entryPer(ing.food) : labelPer(ing.label!);
  return { ...ing, amount, ...linesMacros(per, amount * ing.kept) };
}

// ---------------------------------------------------------------------------
// Per-serving saved meal

const FRACTIONS: Record<number, string> = { 2: "½", 3: "⅓", 4: "¼" };

/** "½ of 3 tbsp olive oil", "1/6 of 2 cups rice". */
export function servingQuantity(line: string, servings: number): string {
  if (servings === 1) return line.slice(0, 60);
  const share = Number.isInteger(servings)
    ? (FRACTIONS[servings] ?? `1/${servings}`)
    : `1/${servings}`;
  return `${share} of ${line}`.slice(0, 60);
}

/**
 * One serving's meal items: each matched line's amount × kept ÷ servings, with
 * numbers from the same entry. The meal's totals are the sum of its items.
 */
export function servingItems(
  ingredients: StoredIngredient[],
  servings: number,
): MealItem[] {
  return ingredients
    .filter((i): i is MatchedIngredient => i.status === "matched")
    .map((ing) => {
      const perServing = (ing.amount * ing.kept) / servings;
      const per = ing.food ? entryPer(ing.food) : labelPer(ing.label!);
      const m = linesMacros(per, perServing);
      return {
        name: ing.name,
        quantity: servingQuantity(ing.line, servings),
        calories: m.calories,
        protein_g: m.protein_g,
        portion: 1,
        confidence: "high" as const,
        ...(ing.food
          ? { food: ing.food, amount: round1(perServing) }
          : { label: { kind: "package" as const, source_url: null } }),
      };
    });
}

export function recipeTotals(ingredients: StoredIngredient[]) {
  const matched = ingredients.filter(
    (i): i is MatchedIngredient => i.status === "matched",
  );
  const sum = (k: "calories" | "protein_g" | "carbs_g" | "fat_g") =>
    round1(matched.reduce((t, i) => t + (i[k] ?? 0), 0));
  return {
    calories: Math.round(sum("calories")),
    protein_g: sum("protein_g"),
    carbs_g: sum("carbs_g"),
    fat_g: sum("fat_g"),
  };
}

export function servingMeal(ingredients: StoredIngredient[], servings: number) {
  const items = servingItems(ingredients, servings);
  return { items, ...mealTotals(items) };
}

// ---------------------------------------------------------------------------
// Yield and links

/** "4 servings" → 4; "8 to 12 servings" / "8-12" → 8 (the smaller); else null. */
export function servingsFromYield(text: string): number | null {
  const m = /(\d+(?:\.\d+)?)(?:\s*(?:-|–|to)\s*(\d+(?:\.\d+)?))?/.exec(text);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= MAX_SERVINGS ? n : null;
}

const TRACKING = /^(utm_\w+|fbclid|gclid|mc_cid|mc_eid|ref|ref_src|igshid)$/i;

/** The https link without tracking parameters or #fragment; null if not https. */
export function cleanSourceUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  for (const key of [...url.searchParams.keys()])
    if (TRACKING.test(key)) url.searchParams.delete(key);
  url.hash = "";
  const out = url.toString();
  return out.length <= 500 ? out : null;
}
