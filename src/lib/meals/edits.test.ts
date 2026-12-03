import { describe, expect, it } from "vitest";
import { calorieChange, mealEdit } from "./edits";

const bowl = { name: "Chicken bowl", calories: 600, protein_g: 40, portion: 1 };
const fries = { name: "Fries", calories: 320, protein_g: 4, portion: 1 };

describe("mealEdit", () => {
  it("is unedited when saved as shown", () => {
    expect(mealEdit([bowl, fries], [bowl, fries])).toEqual({
      edited: false,
      parsed: { calories: 920, protein_g: 44 },
    });
  });

  it("notices a portion change", () => {
    expect(
      mealEdit([bowl, fries], [bowl, { ...fries, portion: 0.5 }]).edited,
    ).toBe(true);
  });

  it("notices removed or added items and renames", () => {
    expect(mealEdit([bowl, fries], [bowl]).edited).toBe(true);
    expect(mealEdit([bowl], [bowl, fries]).edited).toBe(true);
    expect(mealEdit([bowl], [{ ...bowl, name: "Salmon bowl" }]).edited).toBe(
      true,
    );
  });

  it("ignores folding portions into the numbers (switch to manual)", () => {
    const half = { ...fries, portion: 0.5 };
    const folded = { ...fries, calories: 160, protein_g: 2, portion: 1 };
    expect(mealEdit([half], [folded]).edited).toBe(false);
  });

  it("ignores case and surrounding spaces in names", () => {
    expect(mealEdit([bowl], [{ ...bowl, name: " chicken bowl " }]).edited).toBe(
      false,
    );
  });
});

describe("calorieChange", () => {
  it("is relative to the card as first shown, either direction", () => {
    expect(calorieChange(800, 1000)).toBe(0.25);
    expect(calorieChange(800, 600)).toBe(0.25);
  });

  it("handles a card that started at 0", () => {
    expect(calorieChange(0, 0)).toBe(0);
    expect(calorieChange(0, 200)).toBe(1);
  });
});
