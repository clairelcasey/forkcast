import { itemMacros, mealTotals, type PortionedItem } from "./meal-math";

// Edit tracking: how much a confirm card changed between opening and saving.
// Plain code, so the edit rate and candidate eval cases don't depend on AI.

type ComparableItem = PortionedItem & { name: string };

/**
 * What an item contributes, ignoring how it's written: switching a card to
 * manual folds portions into the numbers, which isn't an edit by itself.
 */
const fingerprint = (items: ComparableItem[]) =>
  JSON.stringify(
    items.map((i) => {
      const m = itemMacros(i);
      return [i.name.trim().toLowerCase(), m.calories, m.protein_g];
    }),
  );

export type MealEdit = {
  edited: boolean;
  parsed: { calories: number; protein_g: number };
};

export function mealEdit(
  parsed: ComparableItem[],
  saved: ComparableItem[],
): MealEdit {
  return {
    edited: fingerprint(parsed) !== fingerprint(saved),
    parsed: mealTotals(parsed),
  };
}

/**
 * Relative calorie change from the card as first shown, e.g. 0.3 for +30%
 * or -30%. A card that started at 0 and was given calories counts as 100%.
 */
export function calorieChange(parsed: number, saved: number): number {
  if (parsed === 0) return saved === 0 ? 0 : 1;
  return Math.abs(saved - parsed) / parsed;
}

/** Above this calorie change, an edited card is a candidate eval case. */
export const HEAVY_EDIT_CHANGE = 0.25;
