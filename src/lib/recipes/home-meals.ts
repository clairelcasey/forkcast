// Home-cooked meals as saved meals (issue #47). A reviewed JSON list of
// recipes (ingredients matched to USDA entries, whole-recipe amounts) becomes
// per-serving saved meals and a private SQL file the owner runs in Supabase.
// The numbers are computed here from entry × amount (CLAUDE.md rule 5).
//
// The input holds personal recipes: keep it out of git (see
// scripts/home-meals-sql.ts). Tests use made-up recipes only.

import { z } from "zod";
import type { MealItem } from "@/lib/meals/item-schema";
import { mealTotals } from "@/lib/meals/meal-math";
import { mealMatchKey } from "@/lib/meals/normalize";
import { foodEntrySchema } from "@/server/nutrition/schema";
import type { FoodEntry } from "@/server/nutrition/types";

const ingredientSchema = z.object({
  /** Short item name shown on the card, e.g. "Extra-firm tofu". */
  name: z.string().trim().min(1).max(120),
  /** The whole recipe's amount as written, e.g. "1 (14-ounce) package". */
  quantity: z.string().trim().min(1).max(60),
  /** USDA entry; null means not matched yet (flagged, never guessed). */
  food: foodEntrySchema.nullable(),
  /**
   * Numbers printed on a package label, for packaged foods USDA doesn't
   * have. Read from the label, never estimated. Used only when `food` is null.
   */
  label: z
    .object({
      /** The label's serving, in g or ml, e.g. 269 for "1 burrito (269 g)". */
      per: z.number().positive().max(3000),
      calories: z.number().min(0).max(5000),
      protein_g: z.number().min(0).max(500),
    })
    .optional(),
  /** Whole-recipe amount in the entry's basis unit (g or ml). */
  amount: z.number().positive().max(10000).nullable(),
  /** Leave out of the meal (salt, water, "to taste"), with a reason. */
  skip: z.string().trim().min(1).max(120).optional(),
});

export const homeMealSchema = z.object({
  name: z.string().trim().min(1).max(120),
  nickname: z.string().trim().min(1).max(40).optional(),
  /** Recipe link, kept for the recipes table (issue #56); not saved yet. */
  source_url: z.url({ protocol: /^https$/ }).optional(),
  /** How many portions the user splits the recipe into. */
  servings: z.number().min(1).max(24),
  ingredients: z.array(ingredientSchema).min(1).max(30),
});

export const homeMealsFileSchema = z.object({
  meals: z.array(homeMealSchema).min(1).max(100),
});

export type HomeMeal = z.infer<typeof homeMealSchema>;
type Ingredient = z.infer<typeof ingredientSchema>;

export type BuiltMeal = {
  name: string;
  nickname: string | null;
  match_key: string;
  items: MealItem[];
  calories: number;
  protein_g: number;
};

export type BuildResult =
  | { ok: true; meal: BuiltMeal }
  | { ok: false; name: string; problems: string[] };

const round1 = (x: number) => Math.round(x * 10) / 10;

/** Calories and protein for `amount` of a food (same rounding as the parser). */
function macros(food: FoodEntry, amount: number) {
  const factor = amount / food.basis.amount;
  return {
    calories: round1(food.calories * factor),
    protein_g: round1(food.protein_g * factor),
  };
}

const FRACTIONS: Record<number, string> = { 2: "½", 3: "⅓", 4: "¼" };

/** "1 tbsp" for one serving; "½ of 3 tbsp" or "1/6 of 2 cups" otherwise. */
export function servingQuantity(quantity: string, servings: number): string {
  if (servings === 1) return quantity;
  const share = FRACTIONS[servings] ?? `1/${servings}`;
  const text = `${share} of ${quantity}`;
  return text.length <= 60 ? text : text.slice(0, 60);
}

function problemsOf(ing: Ingredient): string | null {
  if (ing.skip) return null;
  if (ing.food && ing.label)
    return `${ing.name}: both a USDA entry and a label`;
  if (!ing.food && !ing.label) return `${ing.name}: no USDA match, confirm one`;
  if (!ing.amount) return `${ing.name}: no amount`;
  return null;
}

/**
 * One recipe → one saved meal: an item per ingredient, scaled to a serving.
 * Refuses when any ingredient is unmatched, so nothing is guessed.
 */
export function buildHomeMeal(meal: HomeMeal): BuildResult {
  const problems = meal.ingredients
    .map(problemsOf)
    .filter((p): p is string => p !== null);
  const used = meal.ingredients.filter((i) => !i.skip);
  if (used.length === 0) problems.push("every ingredient is skipped");
  if (used.length > 20) problems.push("more than 20 items");
  if (problems.length > 0) return { ok: false, name: meal.name, problems };

  const items: MealItem[] = used.map((ing) => {
    const perServing = ing.amount! / meal.servings;
    const base = {
      name: ing.name,
      quantity: servingQuantity(ing.quantity, meal.servings),
      portion: 1,
      confidence: "high" as const,
    };
    if (ing.label) {
      // Label items carry no entry, like a manual item on the card.
      const factor = perServing / ing.label.per;
      return {
        ...base,
        calories: round1(ing.label.calories * factor),
        protein_g: round1(ing.label.protein_g * factor),
      };
    }
    return {
      ...base,
      ...macros(ing.food!, perServing),
      food: ing.food!,
      amount: round1(perServing),
    };
  });

  return {
    ok: true,
    meal: {
      name: meal.name,
      nickname: meal.nickname ?? null,
      match_key: mealMatchKey(meal.name),
      items,
      ...mealTotals(items),
    },
  };
}

/** A markdown review table: one row per item, then the per-serving total. */
export function reviewTable(meal: HomeMeal, built: BuiltMeal): string {
  const lines = [
    `### ${built.name}${built.nickname ? ` ("${built.nickname}")` : ""}`,
    "",
    `Serving: 1 of ${meal.servings}${meal.source_url ? ` · ${meal.source_url}` : ""}`,
    "",
    "| Item | Per serving | g/ml | Cal | Protein | USDA entry |",
    "|---|---|--:|--:|--:|---|",
    ...built.items.map((i) => {
      const source = i.food
        ? `${i.food.name}${i.food.brand ? ` (${i.food.brand})` : ""} [${i.food.providerId}]`
        : "package label";
      return `| ${i.name} | ${i.quantity} | ${i.amount ?? ""} | ${Math.round(i.calories)} | ${i.protein_g} | ${source} |`;
    }),
    ...meal.ingredients
      .filter((i) => i.skip)
      .map((i) => `| ${i.name} | ${i.quantity} | | | | skipped: ${i.skip} |`),
    `| **Total** | | | **${built.calories}** | **${built.protein_g}** | |`,
  ];
  return lines.join("\n");
}

/** A SQL string literal: standard_conforming_strings is on in Postgres. */
function lit(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * Private SQL for the Supabase SQL editor: inserts the meals for the account
 * with `email`, in one transaction. Safe to run twice: a meal whose match key
 * is already active is skipped, and a nickname already in use is left off.
 */
export function homeMealsSql(email: string, meals: BuiltMeal[]): string {
  const blocks = meals.map((m) => {
    const key = lit(m.match_key);
    const nickname = m.nickname
      ? `case when exists (
        select 1 from public.saved_meals
        where user_id = v_user and lower(nickname) = lower(${lit(m.nickname)})
          and superseded_by is null and not archived
      ) then null else ${lit(m.nickname)} end`
      : "null";
    return `
  if exists (
    select 1 from public.saved_meals
    where user_id = v_user and match_key = ${key}
      and superseded_by is null and not archived
  ) then
    raise notice 'Skipped (already saved): %', ${lit(m.name)};
  else
    insert into public.saved_meals
      (user_id, name, nickname, match_key, items, calories, protein_g)
    values (
      v_user, ${lit(m.name)},
      ${nickname},
      ${key}, ${lit(JSON.stringify(m.items))}::jsonb,
      ${m.calories}, ${m.protein_g}
    );
    raise notice 'Added: %', ${lit(m.name)};
  end if;`;
  });

  return `-- Forkcast: home-cooked saved meals (issue #47). PRIVATE: do not commit.
-- Run in the Supabase SQL editor. Safe to run more than once.
begin;

do $forkcast$
declare
  v_user uuid;
begin
  select id into v_user from auth.users where lower(email) = lower(${lit(email)});
  if v_user is null then
    raise exception 'No Forkcast account for that email';
  end if;
${blocks.join("\n")}
end
$forkcast$;

commit;
`;
}
