import { describe, expect, it } from "vitest";
import { mealItemsSchema } from "./item-schema";
import { estimateItems, estimateProblem, hasEstimate } from "./estimate";

// Made-up meals (rule 8).
describe("estimateProblem", () => {
  it("accepts plausible numbers", () => {
    expect(
      estimateProblem({
        name: "Tacos",
        quantity: "2",
        calories: 500,
        protein_g: 30,
        fiber_g: 6,
      }),
    ).toBeNull();
  });
  it("refuses protein beyond the calories", () => {
    expect(
      estimateProblem({
        name: "Shake",
        quantity: "1",
        calories: 100,
        protein_g: 40,
      }),
    ).toMatch(/protein/);
  });
  it("refuses impossible fiber", () => {
    expect(
      estimateProblem({
        name: "Salad",
        quantity: "1",
        calories: 20,
        protein_g: 1,
        fiber_g: 30,
      }),
    ).toMatch(/fiber/);
  });
});

describe("estimateItems", () => {
  it("marks every item and keeps it a valid meal item", () => {
    const items = estimateItems(
      [
        {
          name: "Tacos",
          quantity: "2",
          calories: 499.6,
          protein_g: 30.04,
          fiber_g: 6,
        },
      ],
      "claude",
    );
    expect(items).toEqual([
      {
        name: "Tacos",
        quantity: "2",
        calories: 500,
        protein_g: 30,
        portion: 1,
        confidence: null,
        nutrients: { fiber_g: 6 },
        estimate: { by: "claude" },
      },
    ]);
    expect(mealItemsSchema.safeParse(items).success).toBe(true);
    expect(hasEstimate(items)).toBe(true);
    expect(hasEstimate([{ name: "x" }])).toBe(false);
  });
});
