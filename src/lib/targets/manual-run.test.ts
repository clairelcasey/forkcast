import { describe, expect, it } from "vitest";
import {
  formatRunDistance,
  parseDistance,
  runCaloriesEstimate,
} from "./manual-run";

describe("parseDistance", () => {
  it("reads miles and kilometers into meters", () => {
    expect(parseDistance("6.2", "mi")).toBe(9978);
    expect(parseDistance("10", "km")).toBe(10000);
  });

  it("accepts a comma decimal and spaces", () => {
    expect(parseDistance(" 13,1 ", "mi")).toBe(21082);
    expect(parseDistance(".5", "mi")).toBe(805);
  });

  it("rejects empty, non-numeric, zero and implausible values", () => {
    for (const bad of ["", "abc", "6 miles", "-3", "0", "0.05", "1e3"]) {
      expect(parseDistance(bad, "mi")).toBeNull();
    }
    expect(parseDistance("101", "mi")).toBeNull();
    expect(parseDistance("100", "mi")).not.toBeNull();
    expect(parseDistance("161", "km")).toBeNull();
  });
});

describe("formatRunDistance", () => {
  it("shows one decimal in the user's unit", () => {
    expect(formatRunDistance(9978, "mi")).toBe("6.2 mi");
    expect(formatRunDistance(21097, "km")).toBe("21.1 km");
  });
});

describe("runCaloriesEstimate", () => {
  it("is about 1 kcal per kg per km", () => {
    expect(runCaloriesEstimate(10000, 60)).toBe(600);
  });

  it("is null without a weight", () => {
    expect(runCaloriesEstimate(10000, null)).toBeNull();
    expect(runCaloriesEstimate(10000, 0)).toBeNull();
  });
});
