import { describe, expect, it } from "vitest";
import type { FoodEntry } from "@/server/nutrition/types";
import {
  addCounts,
  emptyCounts,
  fillList,
  fillLog,
  idsToLookUp,
  sameEntry,
  summaryText,
} from "./backfill";

// Made-up entries (per 100 g).
const oatsStored = {
  provider: "usda",
  providerId: "111",
  name: "Oats",
  brand: null,
  basis: { amount: 100, unit: "g" },
  calories: 379,
  protein_g: 13.2,
  carbs_g: 67.7,
  fat_g: 6.5,
  serving: null,
  kind: "SR Legacy",
};
const oatsFresh: FoodEntry = {
  ...(oatsStored as FoodEntry),
  nutrients: { fiber_g: 10.1, sodium_mg: 6 },
};
const item = (food: object | undefined, extra: object = {}) => ({
  name: "Oats",
  quantity: "40 g",
  calories: 151.6,
  protein_g: 5.3,
  portion: 1,
  confidence: "high",
  ...(food ? { food, amount: 40 } : {}),
  ...extra,
});

describe("idsToLookUp", () => {
  it("finds USDA entries without nutrients, once each", () => {
    expect(
      idsToLookUp([
        [item(oatsStored), item(oatsStored)],
        [item({ ...oatsStored, providerId: "222" })],
        // Already has nutrients, typed by hand, or not a list: skipped.
        [item(oatsFresh), item(undefined)],
        null,
        [{ line: "salt", food: null }],
      ]),
    ).toEqual(["111", "222"]);
  });
});

describe("sameEntry", () => {
  it("allows rounding but not changed numbers or basis", () => {
    expect(sameEntry(oatsStored, oatsFresh)).toBe(true);
    expect(sameEntry(oatsStored, { ...oatsFresh, calories: 379.4 })).toBe(true);
    expect(sameEntry(oatsStored, { ...oatsFresh, calories: 389 })).toBe(false);
    expect(sameEntry(oatsStored, { ...oatsFresh, protein_g: 14 })).toBe(false);
    expect(
      sameEntry(oatsStored, {
        ...oatsFresh,
        basis: { amount: 100, unit: "ml" },
      }),
    ).toBe(false);
  });
});

describe("fillList", () => {
  const fresh = new Map([["111", oatsFresh]]);

  it("adds only nutrients, keeping everything else as stored", () => {
    const list = [item(oatsStored, { nickname: "kept" }), item(undefined)];
    const { list: out, counts } = fillList(list, fresh);
    expect(out).toEqual([
      item(
        { ...oatsStored, nutrients: oatsFresh.nutrients },
        {
          nickname: "kept",
        },
      ),
      item(undefined),
    ]);
    expect(counts.filled).toBe(1);
    // The input isn't changed.
    expect((list[0].food as object & { nutrients?: object }).nutrients).toBe(
      undefined,
    );
  });

  it("leaves entries whose numbers changed or that are gone", () => {
    const changed = { ...oatsStored, calories: 300 };
    const gone = { ...oatsStored, providerId: "999" };
    const { list, counts } = fillList([item(changed), item(gone)], fresh);
    expect(list).toBeNull();
    expect([...counts.changed]).toEqual(["111"]);
    expect([...counts.notFound]).toEqual(["999"]);
  });

  it("marks entries USDA has no extra numbers for as checked", () => {
    const bare = new Map([["111", { ...oatsFresh, nutrients: undefined }]]);
    const { list, counts } = fillList([item(oatsStored)], bare);
    expect(counts.filled).toBe(0);
    expect([...counts.noNumbers]).toEqual(["111"]);
    expect(list).toEqual([item({ ...oatsStored, nutrients: {} })]);
    // …so it isn't looked up again.
    expect(idsToLookUp([list])).toEqual([]);
  });

  it("works on recipe ingredients too", () => {
    const { list } = fillList(
      [{ line: "1 cup oats", food: oatsStored, amount: 80 }],
      fresh,
    );
    expect(list).toEqual([
      {
        line: "1 cup oats",
        food: { ...oatsStored, nutrients: oatsFresh.nutrients },
        amount: 80,
      },
    ]);
  });
});

describe("fillLog", () => {
  it("recomputes the log's stored nutrients from the filled items", () => {
    const fresh = new Map([["111", oatsFresh]]);
    const { update } = fillLog(
      [item(oatsStored), item(undefined, { nutrients: { fiber_g: 2 } })],
      fresh,
    );
    expect(update?.nutrients).toEqual({
      totals: { carbs_g: 27.1, fat_g: 2.6, fiber_g: 6, sodium_mg: 2 },
      partial: ["carbs_g", "fat_g", "sodium_mg"],
    });
  });
  it("is null when nothing changes", () => {
    expect(fillLog([item(undefined)], new Map()).update).toBeNull();
  });
});

describe("summaryText", () => {
  it("says what was filled and what was left", () => {
    const counts = emptyCounts();
    addCounts(counts, { ...emptyCounts(), changed: new Set(["1", "2"]) });
    expect(
      summaryText({ savedMeals: 3, logs: 12, recipes: 1, counts, more: false }),
    ).toBe(
      "Filled in 3 saved meals, 12 past logs, 1 recipe. 2 foods were left as they were because USDA's numbers changed since. Re-estimate meals with them to update.",
    );
  });
  it("says when there's nothing to do, or more to do", () => {
    const none = { savedMeals: 0, logs: 0, recipes: 0, counts: emptyCounts() };
    expect(summaryText({ ...none, more: false })).toBe(
      "Everything already has fiber numbers.",
    );
    expect(summaryText({ ...none, logs: 1, more: true })).toBe(
      "Filled in 1 past log. There's more: run it again to continue.",
    );
  });
});
