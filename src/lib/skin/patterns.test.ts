import { describe, expect, it } from "vitest";
import { addDays } from "@/lib/meals/days";
import {
  foodKey,
  patternsText,
  patternStart,
  PATTERN_DAYS,
  skinPatterns,
} from "./patterns";

// Made-up meals and skin entries (rule 8).
const today = "2026-12-19";
const item = (name: string, usda = false) => ({
  name,
  ...(usda ? { food: { id: "1" } } : {}),
});

describe("foodKey", () => {
  it("groups USDA entries by their first part", () => {
    expect(foodKey(item("Milk, whole, 3.25% milkfat", true))).toBe("milk");
  });
  it("keeps typed names whole", () => {
    expect(foodKey(item("Ice cream, vanilla"))).toBe("ice cream, vanilla");
  });
  it("ignores junk", () => {
    expect(foodKey(null)).toBeNull();
    expect(foodKey({ name: "  " })).toBeNull();
  });
});

describe("patternStart", () => {
  it("starts at the first entry, at most PATTERN_DAYS back", () => {
    expect(patternStart(today, null)).toBeNull();
    expect(patternStart(today, "2026-12-10")).toBe("2026-12-10");
    expect(patternStart(today, "2025-01-01")).toBe(
      addDays(today, -(PATTERN_DAYS - 1)),
    );
  });
});

describe("skinPatterns", () => {
  it("says when nothing is logged", () => {
    const p = skinPatterns({ today, firstEntry: null, skin: [], meals: [] });
    expect(p.not_enough).toMatch(/Nothing/);
  });

  it("needs enough tracked days", () => {
    const p = skinPatterns({
      today,
      firstEntry: addDays(today, -5),
      skin: [{ local_date: addDays(today, -5), kind: "pimple" }],
      meals: Array.from({ length: 9 }, (_, i) => ({
        local_date: addDays(today, -i),
        items: [item("Oats")],
      })),
    });
    expect(p.tracked_days).toBe(6);
    expect(p.not_enough).toMatch(/14 days/);
  });

  // 30 days; "ice cream" on every 5th day, a pimple 2 days after each.
  const start = addDays(today, -29);
  const meals: { local_date: string; items: unknown[] }[] = [];
  const skin = [{ local_date: start, kind: "note" }];
  for (let i = -3; i < 30; i++) {
    const d = addDays(start, i);
    const items = [item("Oats")];
    if (i >= 0 && i % 5 === 0) {
      items.push(item("Ice cream"));
      if (i + 2 < 30) skin.push({ local_date: addDays(d, 2), kind: "pimple" });
    }
    meals.push({ local_date: d, items });
  }

  it("finds a food eaten before flare-ups", () => {
    const p = skinPatterns({ today, firstEntry: start, skin, meals });
    expect(p.tracked_days).toBe(30);
    expect(p.flare_days).toBe(6);
    expect(p.not_enough).toBeNull();
    expect(p.foods.map((f) => f.food)).toEqual(["ice cream"]);
    const ice = p.foods[0];
    expect(ice.flares_with).toBe(6);
    expect(ice.flares_without).toBe(0);
    expect(ice.days_with + ice.days_without).toBe(30);
    // Oats every day: no days without, so never compared.
    expect(patternsText(p)).toMatch(/Ice cream: flare-up on 6 of/);
  });

  it("notes don't count as flare-ups", () => {
    const notes = skin.map((s) => ({ ...s, kind: "note" }));
    const p = skinPatterns({ today, firstEntry: start, skin: notes, meals });
    expect(p.flare_days).toBe(0);
    expect(p.not_enough).toMatch(/pimple or breakout/);
  });

  it("skips days with no meals logged before them", () => {
    const p = skinPatterns({
      today,
      firstEntry: start,
      skin,
      meals: meals.filter((m) => m.local_date < addDays(start, 10)),
    });
    // Days up to start+12 still have a logged day within 3 days before.
    expect(p.tracked_days).toBe(13);
  });
});
