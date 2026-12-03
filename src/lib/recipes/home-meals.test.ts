import { describe, expect, it } from "vitest";
import type { FoodEntry } from "@/server/nutrition/types";
import {
  buildHomeMeal,
  homeMealSchema,
  homeMealsSql,
  servingQuantity,
  type HomeMeal,
} from "./home-meals";

// Made-up entries and recipes (rule 8).
const food = (id: string, calories: number, protein_g: number): FoodEntry => ({
  provider: "usda",
  providerId: id,
  name: `Test food ${id}`,
  brand: null,
  basis: { amount: 100, unit: "g" },
  calories,
  protein_g,
  carbs_g: null,
  fat_g: null,
  serving: null,
  kind: "SR Legacy",
});

const stew: HomeMeal = {
  name: "Pretend Bean Stew",
  nickname: "bean stew",
  source_url: "https://example.com/recipes/bean-stew",
  servings: 4,
  ingredients: [
    { name: "Beans", quantity: "2 cans", food: food("1", 100, 7), amount: 800 },
    { name: "Oil", quantity: "2 tbsp", food: food("2", 884, 0), amount: 28 },
    {
      name: "Salt",
      quantity: "to taste",
      food: null,
      amount: null,
      skip: "no calories",
    },
  ],
};

describe("buildHomeMeal", () => {
  it("scales each ingredient to one serving and totals the items", () => {
    const result = buildHomeMeal(stew);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { meal } = result;
    expect(meal.items).toHaveLength(2);
    expect(meal.items[0]).toMatchObject({
      name: "Beans",
      quantity: "¼ of 2 cans",
      amount: 200,
      calories: 200,
      protein_g: 14,
      portion: 1,
    });
    expect(meal.items[1]).toMatchObject({ amount: 7, calories: 61.9 });
    // Totals equal the sum of items.
    const sum = meal.items.reduce((t, i) => t + i.calories * i.portion, 0);
    expect(meal.calories).toBe(Math.round(sum));
    expect(meal.calories).toBe(262);
    expect(meal.protein_g).toBe(14);
    expect(meal.match_key).toBe("pretend bean stew");
    expect(meal.nickname).toBe("bean stew");
  });

  it("flags unmatched ingredients instead of guessing", () => {
    const result = buildHomeMeal({
      ...stew,
      ingredients: [
        ...stew.ingredients,
        { name: "Mystery sauce", quantity: "1 jar", food: null, amount: null },
      ],
    });
    expect(result).toEqual({
      ok: false,
      name: "Pretend Bean Stew",
      problems: ["Mystery sauce: no USDA match, confirm one"],
    });
  });

  it("uses package-label numbers when USDA has no entry", () => {
    const result = buildHomeMeal({
      name: "Pretend Frozen Wrap",
      servings: 1,
      ingredients: [
        {
          name: "Frozen wrap",
          quantity: "1 wrap",
          food: null,
          label: { per: 200, calories: 450, protein_g: 18 },
          amount: 200,
        },
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.meal.items[0]).toEqual({
      name: "Frozen wrap",
      quantity: "1 wrap",
      portion: 1,
      confidence: "high",
      calories: 450,
      protein_g: 18,
    });
    expect(result.meal.calories).toBe(450);
  });

  it("refuses an ingredient with both an entry and a label", () => {
    const result = buildHomeMeal({
      ...stew,
      ingredients: [
        {
          ...stew.ingredients[0],
          label: { per: 100, calories: 1, protein_g: 1 },
        },
      ],
    });
    expect(result.ok).toBe(false);
  });

  it("refuses a meal with every ingredient skipped", () => {
    const result = buildHomeMeal({
      ...stew,
      ingredients: [stew.ingredients[2]],
    });
    expect(result.ok).toBe(false);
  });

  it("keeps one-serving quantities as written", () => {
    expect(servingQuantity("1 medium potato", 1)).toBe("1 medium potato");
    expect(servingQuantity("2 cups", 6)).toBe("1/6 of 2 cups");
    expect(servingQuantity("1 block", 2)).toBe("½ of 1 block");
  });

  it("only accepts https recipe links", () => {
    expect(
      homeMealSchema.safeParse({ ...stew, source_url: "http://example.com" })
        .success,
    ).toBe(false);
  });
});

describe("homeMealsSql", () => {
  const built = buildHomeMeal({ ...stew, name: "Pat's 'stew'" });
  if (!built.ok) throw new Error("fixture");
  const sql = homeMealsSql("someone@example.com", [built.meal]);

  it("runs in one transaction for the account looked up by email", () => {
    expect(sql).toMatch(/^-- .*\nbegin;/m);
    expect(sql).toContain("commit;");
    expect(sql).toContain("where lower(email) = lower('someone@example.com')");
  });

  it("skips meals whose match key is already active (safe to rerun)", () => {
    expect(sql).toContain("match_key = 'pats stew'");
    expect(sql).toContain("Skipped (already saved)");
  });

  it("leaves off a nickname that's already in use", () => {
    expect(sql).toContain("lower(nickname) = lower('bean stew')");
  });

  it("escapes quotes in names and item JSON", () => {
    expect(sql).toContain("'Pat''s ''stew'''");
    const json = sql.match(/'(\[.*\])'::jsonb/)![1].replace(/''/g, "'");
    expect(JSON.parse(json)).toHaveLength(2);
  });
});
