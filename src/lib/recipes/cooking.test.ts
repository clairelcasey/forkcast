import { describe, expect, it } from "vitest";
import type { FoodEntry } from "@/server/nutrition/types";
import {
  batchLabel,
  cookingLines,
  idsMissingPortions,
  lighterScale,
} from "./cooking";
import type { StoredIngredient } from "./recipe";

// Made-up recipe with USDA-shaped entries (rule 8).
const entry = (id: string, name: string): FoodEntry => ({
  provider: "usda",
  providerId: id,
  name,
  brand: null,
  basis: { amount: 100, unit: "g" },
  calories: 884,
  protein_g: 0,
  carbs_g: 0,
  fat_g: 100,
  serving: null,
  kind: "SR Legacy",
});

const matched = (
  line: string,
  food: FoodEntry | null,
  extra: Partial<Extract<StoredIngredient, { status: "matched" }>> = {},
): StoredIngredient => ({
  line,
  name: line,
  status: "matched",
  food,
  amount: 27,
  unit: "g",
  kept: 1,
  calories: 238.7,
  protein_g: 0,
  carbs_g: 0,
  fat_g: 27,
  ...extra,
});

describe("lighterScale", () => {
  it("leaves ordinary lines alone", () => {
    expect(lighterScale("2 tbsp olive oil")).toEqual({
      text: "2 tbsp olive oil",
      factor: 1,
    });
  });

  it("reads one or more lighter suffixes", () => {
    expect(lighterScale("2 tbsp olive oil (half)")).toEqual({
      text: "2 tbsp olive oil",
      factor: 0.5,
    });
    expect(lighterScale("1 cup parmesan (three-quarters) (half)")).toEqual({
      text: "1 cup parmesan",
      factor: 0.375,
    });
  });

  it("keeps other parentheses", () => {
    expect(lighterScale("1 (14-oz) can tomatoes (drained)")).toEqual({
      text: "1 (14-oz) can tomatoes (drained)",
      factor: 1,
    });
  });
});

describe("cookingLines", () => {
  const oil = entry("100", "Oil, olive");
  const ingredients: StoredIngredient[] = [
    matched("2 tbsp olive oil (half)", oil, { kept: 0.5 }),
    matched("1 cup flour", entry("200", "Flour"), {
      portions: [{ label: "1 cup", grams: 125 }],
    }),
    matched("1 bar chocolate", null, {
      label: {
        per: 40,
        unit: "g",
        calories: 210,
        protein_g: 3,
        carbs_g: 20,
        fat_g: 13,
      },
    }),
    { line: "Salt", name: "Salt", status: "skipped", reason: "to taste" },
  ];

  it("lists USDA ids that still need measures", () => {
    expect(idsMissingPortions(ingredients)).toEqual(["100"]);
  });

  it("uses stored measures first, then fetched ones", () => {
    const lines = cookingLines(ingredients, {
      "100": [{ label: "1 tbsp", grams: 13.5 }],
      "200": [{ label: "1 cup", grams: 999 }],
    });
    expect(lines[0]).toMatchObject({
      text: "2 tbsp olive oil",
      factor: 0.5,
      portions: [{ label: "1 tbsp", grams: 13.5 }],
      calories: 239,
      kept: 0.5,
      skipped: null,
    });
    expect(lines[1].portions).toEqual([{ label: "1 cup", grams: 125 }]);
    expect(lines[2].portions).toEqual([]);
    expect(lines[3]).toMatchObject({
      text: "Salt",
      calories: null,
      skipped: "to taste",
    });
  });

  it("works with nothing fetched", () => {
    expect(cookingLines(ingredients)[0].portions).toEqual([]);
  });
});

describe("batchLabel", () => {
  it("labels batch sizes", () => {
    expect([0.5, 1, 2].map(batchLabel)).toEqual(["×½", "×1", "×2"]);
  });
});
