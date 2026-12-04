import { describe, expect, it } from "vitest";
import { mealItemsSchema } from "@/lib/meals/item-schema";
import { mealTotals } from "@/lib/meals/meal-math";
import { labelItemSchema, labelItems, labelProblem } from "./label";

// Made-up products with realistic label numbers (rule 8).
const yogurt = labelItemSchema.parse({
  name: "Acme strawberry Greek yogurt",
  serving: "1 container (150 g)",
  calories: 110,
  protein_g: 12,
  carbs_g: 13,
  fat_g: 0,
  from: "package",
});

const fiberTortilla = labelItemSchema.parse({
  name: "Acme high-fiber tortilla",
  serving: "1 tortilla (45 g)",
  calories: 70,
  protein_g: 5,
  carbs_g: 19,
  fat_g: 2.5,
  from: "package",
});

const burrito = labelItemSchema.parse({
  name: "Example Grill chicken burrito",
  serving: "1 burrito",
  calories: 1005,
  protein_g: 46,
  carbs_g: 118,
  fat_g: 38,
  servings_eaten: 0.5,
  from: "published",
  source_url: "https://example.com/nutrition",
});

describe("labelProblem", () => {
  it("accepts consistent labels, including high-fiber ones", () => {
    expect(labelProblem(yogurt)).toBeNull();
    expect(labelProblem(fiberTortilla)).toBeNull();
    expect(labelProblem(burrito)).toBeNull();
    // A black coffee: almost nothing either way.
    expect(
      labelProblem({
        ...yogurt,
        calories: 5,
        protein_g: 0.3,
        carbs_g: 0,
        fat_g: 0,
      }),
    ).toBeNull();
  });

  it("catches misread numbers", () => {
    expect(labelProblem({ ...yogurt, calories: 1100 })).toMatch(
      /doesn't fit .*about 100 kcal/,
    );
    expect(
      labelProblem({ ...yogurt, calories: 12, protein_g: 110 }),
    ).not.toBeNull();
    expect(labelProblem({ ...burrito, fat_g: 3.8 })).not.toBeNull();
  });

  it("catches parts bigger than the whole", () => {
    expect(labelProblem({ ...fiberTortilla, fiber_g: 15 })).toBeNull();
    expect(labelProblem({ ...fiberTortilla, fiber_g: 25 })).toMatch(
      /fiber is more than total carbs/,
    );
    expect(labelProblem({ ...burrito, sat_fat_g: 40 })).toMatch(
      /saturated fat/,
    );
    expect(
      labelProblem({ ...yogurt, sugars_g: 9, added_sugars_g: 12 }),
    ).toMatch(/added sugars/);
  });
});

describe("labelItems", () => {
  it("stores printed numbers per serving with the servings eaten", () => {
    const result = labelItems([yogurt, burrito]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.items[1]).toEqual({
      name: "Example Grill chicken burrito",
      quantity: "1 burrito",
      calories: 1005,
      protein_g: 46,
      portion: 0.5,
      confidence: null,
      nutrients: { carbs_g: 118, fat_g: 38 },
      label: { kind: "published", source_url: "https://example.com/nutrition" },
    });
    expect(result.items[0].label).toEqual({
      kind: "package",
      source_url: null,
    });
    expect(mealItemsSchema.safeParse(result.items).success).toBe(true);
    expect(mealTotals(result.items)).toEqual({ calories: 613, protein_g: 35 });
  });

  it("keeps printed fiber, sugars and sodium for later", () => {
    const result = labelItems([
      { ...yogurt, sugars_g: 9, added_sugars_g: 5, sodium_mg: 55 },
    ]);
    expect(result.ok && result.items[0].nutrients).toEqual({
      carbs_g: 13,
      fat_g: 0,
      sugars_g: 9,
      added_sugars_g: 5,
      sodium_mg: 55,
    });
  });

  it("saves nothing when any item is off", () => {
    expect(labelItems([yogurt, { ...burrito, calories: 105 }])).toMatchObject({
      ok: false,
      problems: [expect.stringContaining("Example Grill chicken burrito")],
    });
  });

  it("only takes https links", () => {
    expect(
      labelItemSchema.safeParse({
        ...burrito,
        source_url: "http://example.com",
      }).success,
    ).toBe(false);
  });
});
