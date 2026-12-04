import { describe, expect, it } from "vitest";
import {
  itemNutrients,
  mealNutrients,
  nutrientText,
  nutrientsFor,
  storedNutrients,
} from "./nutrients";

// Made-up entries (per 100 g).
const oats = {
  basis: { amount: 100 },
  carbs_g: 67.7,
  fat_g: 6.5,
  nutrients: { fiber_g: 10.1, sugars_g: 1, sodium_mg: 6 },
};
const mystery = { basis: { amount: 100 }, carbs_g: null, fat_g: null };

describe("nutrientsFor", () => {
  it("scales the entry by amount; sodium to the mg", () => {
    expect(nutrientsFor(oats, 40)).toEqual({
      carbs_g: 27.1,
      fat_g: 2.6,
      fiber_g: 4,
      sugars_g: 0.4,
      sodium_mg: 2,
    });
  });
  it("leaves out what the entry doesn't have", () => {
    expect(nutrientsFor(mystery, 50)).toEqual({});
  });
});

describe("itemNutrients", () => {
  it("multiplies by the portion eaten", () => {
    expect(
      itemNutrients({ portion: 0.5, food: oats, amount: 80 }).fiber_g,
    ).toBe(4);
  });
  it("uses printed numbers for label items", () => {
    expect(
      itemNutrients({ portion: 2, nutrients: { fiber_g: 3, sodium_mg: 150 } }),
    ).toEqual({ fiber_g: 6, sodium_mg: 300 });
  });
  it("typed items have none", () => {
    expect(itemNutrients({ portion: 1 })).toEqual({});
  });
});

describe("mealNutrients", () => {
  it("sums, flags partial totals and never turns unknown into zero", () => {
    const t = mealNutrients([
      { portion: 1, food: oats, amount: 40 },
      { portion: 1, nutrients: { fiber_g: 3 } },
      { portion: 1 },
    ]);
    expect(t.fiber_g).toEqual({ value: 7, partial: true });
    expect(t.sodium_mg).toEqual({ value: 2, partial: true });
    expect(t.added_sugars_g).toBeNull();
    expect(nutrientText("fiber_g", t.fiber_g)).toBe("Fiber 7+ g");
    expect(nutrientText("added_sugars_g", t.added_sugars_g)).toBe(
      "Added sugars –",
    );
  });
  it("is complete when every item has the number", () => {
    const t = mealNutrients([{ portion: 1, food: oats, amount: 100 }]);
    expect(t.fiber_g).toEqual({ value: 10.1, partial: false });
  });
});

describe("storedNutrients", () => {
  it("keeps known totals and lists partial keys", () => {
    expect(
      storedNutrients([
        { portion: 1, food: oats, amount: 100 },
        { portion: 1, nutrients: { carbs_g: 10 } },
      ]),
    ).toEqual({
      totals: {
        carbs_g: 77.7,
        fat_g: 6.5,
        fiber_g: 10.1,
        sugars_g: 1,
        sodium_mg: 6,
      },
      partial: ["fat_g", "fiber_g", "sugars_g", "sodium_mg"],
    });
  });
  it("is empty for typed meals", () => {
    expect(storedNutrients([{ portion: 1 }])).toEqual({
      totals: {},
      partial: [],
    });
  });
});
