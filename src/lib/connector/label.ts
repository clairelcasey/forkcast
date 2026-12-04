// log_label_item: numbers copied from a nutrition label or a chain's
// published nutrition page. The only place Claude passes numbers in (rule 5
// allows printed values, never estimates), so they're checked for being
// internally consistent before anything is saved. Plain code.

import { z } from "zod";
import type { MealItem } from "@/lib/meals/item-schema";
import { NUTRIENT_KEYS, type Nutrients } from "@/lib/meals/nutrients";

export const labelItemSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .describe(
      'Product or menu item with brand, e.g. "Chobani strawberry yogurt".',
    ),
  serving: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .describe(
      'The serving the numbers are for, as printed, e.g. "1 container (150 g)".',
    ),
  calories: z.number().min(0).max(2500).describe("Per serving, as printed."),
  protein_g: z.number().min(0).max(200).describe("Per serving, as printed."),
  carbs_g: z
    .number()
    .min(0)
    .max(400)
    .describe("Total carbohydrate per serving, as printed."),
  fat_g: z
    .number()
    .min(0)
    .max(250)
    .describe("Total fat per serving, as printed."),
  sat_fat_g: z
    .number()
    .min(0)
    .max(250)
    .optional()
    .describe("Saturated fat per serving, if printed."),
  fiber_g: z
    .number()
    .min(0)
    .max(200)
    .optional()
    .describe("Dietary fiber per serving, if printed."),
  sugars_g: z
    .number()
    .min(0)
    .max(400)
    .optional()
    .describe("Total sugars per serving, if printed."),
  added_sugars_g: z
    .number()
    .min(0)
    .max(400)
    .optional()
    .describe("Added sugars per serving, if printed."),
  sodium_mg: z
    .number()
    .min(0)
    .max(20000)
    .optional()
    .describe("Sodium in mg per serving, if printed."),
  servings_eaten: z
    .number()
    .min(0.1)
    .max(10)
    .default(1)
    .describe("How many of those servings were eaten (0.5 for half)."),
  from: z
    .enum(["package", "published"])
    .describe(
      "package: a label the user photographed or read out. published: the chain's or maker's own nutrition page.",
    ),
  source_url: z
    .url({ protocol: /^https$/ })
    .max(500)
    .optional()
    .describe("The published page's https link, when there is one."),
});

export type LabelItemInput = z.infer<typeof labelItemSchema>;

/**
 * Do the calories fit the macros? 4/4/9 kcal per gram, with room for fiber,
 * sugar alcohols and label rounding (fiber makes the macro estimate high).
 * Catches misread digits like 1500 for 150, or protein in place of calories.
 */
export function labelProblem(item: LabelItemInput): string | null {
  const fromMacros = 4 * item.protein_g + 4 * item.carbs_g + 9 * item.fat_g;
  const low = 0.6 * fromMacros - 20;
  const high = 1.25 * fromMacros + 20;
  if (item.calories < low || item.calories > high) {
    return `${item.name}: ${item.calories} kcal doesn't fit ${item.protein_g} g protein, ${item.carbs_g} g carbs and ${item.fat_g} g fat (about ${Math.round(fromMacros)} kcal). Check the label again.`;
  }
  // Parts can't be bigger than the whole (1 g of room for label rounding).
  const parts: [number | undefined, number | undefined, string][] = [
    [item.sat_fat_g, item.fat_g, "saturated fat is more than total fat"],
    [item.fiber_g, item.carbs_g, "fiber is more than total carbs"],
    [item.sugars_g, item.carbs_g, "sugars are more than total carbs"],
    [
      item.added_sugars_g,
      item.sugars_g,
      "added sugars are more than total sugars",
    ],
  ];
  for (const [part, whole, what] of parts) {
    if (part !== undefined && whole !== undefined && part > whole + 1)
      return `${item.name}: ${what}. Check the label again.`;
  }
  return null;
}

/** Every printed number beyond calories and protein, per serving. */
function printedNutrients(i: LabelItemInput): Nutrients {
  const out: Nutrients = {};
  for (const key of NUTRIENT_KEYS) if (i[key] !== undefined) out[key] = i[key];
  return out;
}

/** Meal items from checked label numbers (per serving × servings eaten). */
export function labelItems(
  inputs: LabelItemInput[],
): { ok: true; items: MealItem[] } | { ok: false; problems: string[] } {
  const problems = inputs
    .map(labelProblem)
    .filter((p): p is string => p !== null);
  if (problems.length) return { ok: false, problems };
  return {
    ok: true,
    items: inputs.map((i) => ({
      name: i.name,
      quantity: i.serving,
      calories: i.calories,
      protein_g: i.protein_g,
      portion: i.servings_eaten,
      confidence: null,
      nutrients: printedNutrients(i),
      label: { kind: i.from, source_url: i.source_url ?? null },
    })),
  };
}
