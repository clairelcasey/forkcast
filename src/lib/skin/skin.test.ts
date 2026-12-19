import { describe, expect, it } from "vitest";
import { skinEntrySchema, skinRow, skinText } from "./skin";

describe("skinEntrySchema", () => {
  it("accepts a pimple with areas and a note", () => {
    const e = skinEntrySchema.parse({
      kind: "pimple",
      count: 2,
      areas: ["chin", "chin", "jaw"],
      note: "  sore  ",
    });
    expect(e).toEqual({
      kind: "pimple",
      count: 2,
      areas: ["chin", "jaw"],
      note: "sore",
    });
  });
  it("needs a note for a note entry", () => {
    expect(skinEntrySchema.safeParse({ kind: "note" }).success).toBe(false);
    expect(skinEntrySchema.safeParse({ kind: "note", note: " " }).success).toBe(
      false,
    );
    expect(
      skinEntrySchema.safeParse({ kind: "note", note: "slept badly" }).success,
    ).toBe(true);
  });
  it("refuses unknown areas and counts out of range", () => {
    expect(
      skinEntrySchema.safeParse({ kind: "pimple", areas: ["toe"] }).success,
    ).toBe(false);
    expect(
      skinEntrySchema.safeParse({ kind: "pimple", count: 0 }).success,
    ).toBe(false);
  });
});

describe("skinRow", () => {
  it("keeps a count only for pimples and areas off notes", () => {
    expect(
      skinRow(
        skinEntrySchema.parse({ kind: "breakout", count: 3, areas: ["back"] }),
      ),
    ).toEqual({ kind: "breakout", count: null, areas: ["back"], note: null });
    expect(
      skinRow(
        skinEntrySchema.parse({
          kind: "note",
          note: "stress",
          areas: ["chin"],
        }),
      ),
    ).toEqual({ kind: "note", count: null, areas: [], note: "stress" });
  });
});

describe("skinText", () => {
  it("reads naturally", () => {
    expect(
      skinText({ kind: "pimple", count: 2, areas: ["chin"], note: "sore" }),
    ).toBe("2 pimples (chin): sore");
    expect(
      skinText({ kind: "pimple", count: null, areas: [], note: null }),
    ).toBe("Pimple");
    expect(
      skinText({ kind: "note", count: null, areas: [], note: "slept badly" }),
    ).toBe("Note: slept badly");
  });
});
