import { describe, expect, it } from "vitest";
import {
  dayFiber,
  fiberLabel,
  fiberProgress,
  incompleteNote,
  itemFiber,
  itemsFiber,
  mealFiber,
  parseFiberTarget,
} from "./fiber";

// Made-up entry (per 100 g).
const oats = {
  basis: { amount: 100 },
  carbs_g: 67.7,
  fat_g: 6.5,
  nutrients: { fiber_g: 10.1 },
};

describe("mealFiber", () => {
  it("reads fiber from stored nutrients", () => {
    expect(mealFiber({ totals: { fiber_g: 9.44 }, partial: [] })).toEqual({
      g: 9.4,
      complete: true,
    });
  });
  it("marks partial totals as incomplete", () => {
    expect(
      mealFiber({ totals: { fiber_g: 3 }, partial: ["fiber_g", "sodium_mg"] }),
    ).toEqual({ g: 3, complete: false });
  });
  it("treats a missing key, null or junk as unknown, never zero", () => {
    for (const n of [
      null,
      undefined,
      "x",
      { totals: { sodium_mg: 40 }, partial: [] },
      { totals: { fiber_g: "5" }, partial: [] },
      { totals: { fiber_g: -1 }, partial: [] },
    ]) {
      expect(mealFiber(n)).toEqual({ g: null, complete: false });
    }
  });
});

describe("dayFiber", () => {
  it("sums known fiber and counts meals without full numbers", () => {
    expect(
      dayFiber([
        { nutrients: { totals: { fiber_g: 9.4 }, partial: [] } },
        { nutrients: { totals: { fiber_g: 3.05 }, partial: ["fiber_g"] } },
        { nutrients: null },
      ]),
    ).toEqual({ eaten: 12.5, incomplete: 2 });
  });
  it("is zero with nothing logged", () => {
    expect(dayFiber([])).toEqual({ eaten: 0, incomplete: 0 });
  });
});

describe("items", () => {
  it("computes fiber from the entry × amount, portion included", () => {
    const item = { portion: 0.5, food: oats, amount: 80 };
    expect(itemFiber(item)).toBe(4);
  });
  it("uses typed or printed fiber, and leaves unknown items out", () => {
    const typed = { portion: 1, nutrients: { fiber_g: 6 } };
    const none = { portion: 1 };
    expect(itemFiber(none)).toBeUndefined();
    expect(itemsFiber([typed, { portion: 1, food: oats, amount: 40 }])).toEqual(
      { g: 10, complete: true },
    );
    expect(itemsFiber([typed, none])).toEqual({ g: 6, complete: false });
    expect(itemsFiber([none])).toEqual({ g: null, complete: false });
  });
});

describe("display", () => {
  it("labels a meal's fiber, with + when some items had no number", () => {
    expect(fiberLabel({ g: 9.4, complete: true })).toBe("9g fiber");
    expect(fiberLabel({ g: 3, complete: false })).toBe("3+g fiber");
    expect(fiberLabel({ g: null, complete: false })).toBeNull();
  });
  it("fills the bar up to the goal and stops there", () => {
    expect(fiberProgress(7, 28)).toBe(0.25);
    expect(fiberProgress(40, 28)).toBe(1);
    expect(fiberProgress(0, 28)).toBe(0);
  });
  it("notes meals without full numbers", () => {
    expect(incompleteNote(0)).toBeNull();
    expect(incompleteNote(1)).toBe("1 meal without full fiber numbers");
    expect(incompleteNote(3)).toBe("3 meals without full fiber numbers");
  });
});

describe("parseFiberTarget", () => {
  it("accepts whole grams from 5 to 100", () => {
    expect(parseFiberTarget("30")).toBe(30);
    expect(parseFiberTarget(" 25.4 ")).toBe(25);
    expect(parseFiberTarget(5)).toBe(5);
    expect(parseFiberTarget(100)).toBe(100);
  });
  it("refuses out-of-range or non-numbers", () => {
    for (const v of ["", "abc", "4", "101", -3, Number.NaN]) {
      expect(parseFiberTarget(v)).toBeNull();
    }
  });
});
