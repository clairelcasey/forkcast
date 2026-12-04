// More than calories and protein (issue #46): carbs, fat, saturated fat,
// fiber, sugars, added sugars and sodium. Every number comes from the
// nutrition-database entry × amount, or from a printed label (rule 5).
// Plain code.

import { z } from "zod";

export const NUTRIENT_KEYS = [
  "carbs_g",
  "fat_g",
  "sat_fat_g",
  "fiber_g",
  "sugars_g",
  "added_sugars_g",
  "sodium_mg",
] as const;

export type NutrientKey = (typeof NUTRIENT_KEYS)[number];

/** Missing keys are unknown, never zero. */
export type Nutrients = Partial<Record<NutrientKey, number>>;

/** The extra nutrients a database entry can carry (carbs and fat sit beside calories). */
export type ExtraNutrientKey = Exclude<NutrientKey, "carbs_g" | "fat_g">;
export type ExtraNutrients = Partial<Record<ExtraNutrientKey, number>>;

const amount = (max: number) => z.number().min(0).max(max).optional();

/** Per a food entry's basis (100 g or 100 ml). Salt is ~39,000 mg sodium. */
export const extraNutrientsSchema = z.object({
  sat_fat_g: amount(1000),
  fiber_g: amount(1000),
  sugars_g: amount(1000),
  added_sugars_g: amount(1000),
  sodium_mg: amount(100000),
});

/** Per one portion of a meal item. */
export const itemNutrientsSchema = z.object({
  carbs_g: amount(1000),
  fat_g: amount(500),
  sat_fat_g: amount(500),
  fiber_g: amount(500),
  sugars_g: amount(1000),
  added_sugars_g: amount(1000),
  sodium_mg: amount(50000),
});

type FoodLike = {
  basis: { amount: number };
  carbs_g: number | null;
  fat_g: number | null;
  nutrients?: ExtraNutrients;
};

const round1 = (x: number) => Math.round(x * 10) / 10;

/** A food's nutrients for `amount` in its basis unit (sodium to the mg). */
export function nutrientsFor(food: FoodLike, amount: number): Nutrients {
  const factor = amount / food.basis.amount;
  const per: Nutrients = {
    ...(food.carbs_g === null ? {} : { carbs_g: food.carbs_g }),
    ...(food.fat_g === null ? {} : { fat_g: food.fat_g }),
    ...food.nutrients,
  };
  return scaleNutrients(per, factor);
}

export function scaleNutrients(n: Nutrients, factor: number): Nutrients {
  const out: Nutrients = {};
  for (const key of NUTRIENT_KEYS) {
    const v = n[key];
    if (v === undefined) continue;
    out[key] =
      key === "sodium_mg" ? Math.round(v * factor) : round1(v * factor);
  }
  return out;
}

type ItemLike = {
  portion: number;
  food?: FoodLike;
  amount?: number;
  nutrients?: Nutrients;
};

/**
 * What one item adds, portion included. Items from a database entry use the
 * entry × amount; label items carry their printed numbers; typed items have
 * none.
 */
export function itemNutrients(item: ItemLike): Nutrients {
  // One rounding step, so 80 g × ½ matches 40 g.
  return item.food && item.amount !== undefined
    ? nutrientsFor(item.food, item.amount * item.portion)
    : scaleNutrients(item.nutrients ?? {}, item.portion);
}

export type NutrientTotal = {
  value: number;
  /** Some items had no number for it, so the real total is higher. */
  partial: boolean;
};

/** Totals per nutrient; null when no item has a number for it. */
export function mealNutrients(
  items: ItemLike[],
): Record<NutrientKey, NutrientTotal | null> {
  const each = items.map(itemNutrients);
  const out = {} as Record<NutrientKey, NutrientTotal | null>;
  for (const key of NUTRIENT_KEYS) {
    const known = each.flatMap((n) => (n[key] === undefined ? [] : [n[key]]));
    if (known.length === 0) {
      out[key] = null;
      continue;
    }
    const sum = known.reduce((a, b) => a + b, 0);
    out[key] = {
      value: key === "sodium_mg" ? Math.round(sum) : round1(sum),
      partial: known.length < items.length,
    };
  }
  return out;
}

export const NUTRIENT_LABELS: Record<
  NutrientKey,
  { name: string; unit: string }
> = {
  carbs_g: { name: "Carbs", unit: "g" },
  fat_g: { name: "Fat", unit: "g" },
  sat_fat_g: { name: "Saturated fat", unit: "g" },
  fiber_g: { name: "Fiber", unit: "g" },
  sugars_g: { name: "Sugars", unit: "g" },
  added_sugars_g: { name: "Added sugars", unit: "g" },
  sodium_mg: { name: "Sodium", unit: "mg" },
};

/** "Fiber 12 g", "Sodium 840+ mg" (partial), "Sugars –" (unknown). */
export function nutrientText(key: NutrientKey, total: NutrientTotal | null) {
  const { name, unit } = NUTRIENT_LABELS[key];
  if (!total) return `${name} –`;
  return `${name} ${total.value}${total.partial ? "+" : ""} ${unit}`;
}

/**
 * What a meal log stores in meal_logs.nutrients: known totals, plus the keys
 * where some item had no number (so the real total is higher). Kept for
 * trends; the main screens show only calories and protein.
 */
export type StoredNutrients = { totals: Nutrients; partial: NutrientKey[] };

export function storedNutrients(items: ItemLike[]): StoredNutrients {
  const all = mealNutrients(items);
  const totals: Nutrients = {};
  const partial: NutrientKey[] = [];
  for (const key of NUTRIENT_KEYS) {
    const t = all[key];
    if (!t) continue;
    totals[key] = t.value;
    if (t.partial) partial.push(key);
  }
  return { totals, partial };
}
