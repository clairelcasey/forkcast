import { describe, expect, it } from "vitest";
import {
  skinDayEntries,
  skinDayLine,
  skinHistory,
  skinHistoryLines,
} from "./days";
import type { SkinRow } from "./skin";

// Made-up entries (rule 8).
const row = (
  id: string,
  local_date: string,
  kind: string,
  { time = "12:00:00Z", ...extra }: Partial<SkinRow> & { time?: string } = {},
): SkinRow => ({
  id,
  local_date,
  logged_at: `${local_date}T${time}`,
  kind,
  count: null,
  areas: [],
  note: null,
  ...extra,
});

describe("skinDayEntries / skinDayLine", () => {
  it("lists the day's entries in time order", () => {
    const entries = skinDayEntries([
      row("b", "2026-12-18", "note", {
        note: "stressed",
        time: "20:00:00Z",
      }),
      row("a", "2026-12-18", "pimple", {
        count: 2,
        areas: ["chin"],
        time: "08:00:00Z",
      }),
    ]);
    expect(entries.map((e) => e.id)).toEqual(["a", "b"]);
    expect(skinDayLine(entries)).toBe(
      "Skin log: 2 pimples (chin); Note: stressed",
    );
    expect(skinDayLine([])).toBeNull();
  });
});

describe("skinHistory", () => {
  const range = { from: "2026-12-10", to: "2026-12-19" };
  const rows = [
    row("1", "2026-12-12", "pimple"),
    row("2", "2026-12-12", "note", { note: "new cleanser" }),
    row("3", "2026-12-15", "note", { note: "slept badly" }),
    row("4", "2026-12-18", "breakout"),
  ];

  it("counts flare-up days from the first entry", () => {
    const h = skinHistory(range, rows, "2026-12-12");
    expect(h.days_tracked).toBe(8);
    expect(h.flare_up_days).toBe(2);
    expect(h.days.map((d) => d.date)).toEqual([
      "2026-12-18",
      "2026-12-15",
      "2026-12-12",
    ]);
    expect(h.days[1].flare_up).toBe(false);
    expect(skinHistoryLines(h)).toEqual([
      "Skin log: a pimple or breakout on 2 of 8 days (log started 2026-12-12; days without an entry count as clear).",
      "2026-12-18: Breakout",
      "2026-12-15: Note: slept badly",
      "2026-12-12: Pimple; Note: new cleanser",
    ]);
  });

  it("covers the whole range when the log started earlier", () => {
    expect(skinHistory(range, rows, "2026-11-01").days_tracked).toBe(10);
  });

  it("says nothing without a skin log, and notes a later start", () => {
    expect(skinHistoryLines(skinHistory(range, [], null))).toEqual([]);
    expect(skinHistoryLines(skinHistory(range, [], "2026-12-25"))).toEqual([
      "Skin log: started 2026-12-25, after this range.",
    ]);
  });
});
