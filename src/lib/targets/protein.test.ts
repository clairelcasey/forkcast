import { describe, expect, it } from "vitest";
import {
  changeTargets,
  fromProfile,
  parseProteinTarget,
  parseProteinTargets,
  proteinTargetsText,
  sameTargets,
  toProfile,
} from "./protein";

const current = { rest: 80, strength: 90, run: 85, long_run: 100 };

describe("protein targets", () => {
  it("accepts whole grams from 40 to 250", () => {
    expect(parseProteinTarget(" 95.4 ")).toBe(95);
    expect(parseProteinTarget(40)).toBe(40);
    expect(parseProteinTarget("250")).toBe(250);
    for (const v of ["", "abc", "39", 251, Number.NaN, null, undefined])
      expect(parseProteinTarget(v)).toBeNull();
  });

  it("needs all four day types", () => {
    expect(parseProteinTargets(current)).toEqual(current);
    expect(parseProteinTargets({ ...current, run: "" })).toBeNull();
    expect(parseProteinTargets({ rest: 80 })).toBeNull();
  });

  it("keeps each day type in its own profile column", () => {
    expect(toProfile(current)).toEqual({
      protein_rest_g: 80,
      protein_strength_g: 90,
      protein_run_g: 85,
      protein_long_run_g: 100,
    });
    expect(fromProfile(toProfile(current))).toEqual(current);
  });

  it("changes only what was given; a day type wins over every_day", () => {
    expect(changeTargets(current, { run: 95 })).toEqual({
      ...current,
      run: 95,
    });
    expect(changeTargets(current, { every_day: 95, long_run: 105 })).toEqual({
      rest: 95,
      strength: 95,
      run: 95,
      long_run: 105,
    });
    expect(sameTargets(current, changeTargets(current, {}))).toBe(true);
  });

  it("describes the targets", () => {
    expect(proteinTargetsText(changeTargets(current, { every_day: 95 }))).toBe(
      "95g every day",
    );
    expect(proteinTargetsText(current)).toBe(
      "rest days 80g, pilates or strength days 90g, run days 85g, long-run days 100g",
    );
  });
});
