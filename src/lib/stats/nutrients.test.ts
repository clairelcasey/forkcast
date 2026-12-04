import { describe, expect, it } from "vitest";
import { nutrientAverages } from "./nutrients";

describe("nutrientAverages", () => {
  const logs = [
    {
      local_date: "2026-12-01",
      nutrients: { totals: { fiber_g: 10, sodium_mg: 500 }, partial: [] },
    },
    {
      local_date: "2026-12-01",
      nutrients: {
        totals: { fiber_g: 4, sodium_mg: 301 },
        partial: ["sodium_mg" as const],
      },
    },
    { local_date: "2026-12-02", nutrients: null }, // before #46, or typed
    {
      local_date: "2026-12-02",
      nutrients: { totals: {}, partial: [] },
    },
  ];
  const { days, rows } = nutrientAverages(logs);
  const row = (k: string) => rows.find((r) => r.key === k)!;

  it("averages over days with logs", () => {
    expect(days).toBe(2);
    expect(row("fiber_g").perDay).toBe(7);
    expect(row("sodium_mg").perDay).toBe(401);
  });

  it("counts meals with full numbers", () => {
    expect(row("fiber_g").coverage).toEqual({ count: 2, total: 4, rate: 0.5 });
    expect(row("sodium_mg").coverage.count).toBe(1);
  });

  it("shows unknown, not zero, when no meal had a number", () => {
    expect(row("added_sugars_g").perDay).toBeNull();
    expect(nutrientAverages([]).rows[0].perDay).toBeNull();
  });
});
