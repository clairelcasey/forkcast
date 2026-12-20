import { describe, expect, it } from "vitest";
import {
  cleanNote,
  isManualSessionType,
  MAX_WORKOUT_NOTE,
  oneSessionPerType,
  sessionTypeSchema,
} from "./manual";

describe("cleanNote", () => {
  it("trims and collapses whitespace", () => {
    expect(cleanNote("  legs,\n 3x10  leg press ")).toBe(
      "legs, 3x10 leg press",
    );
  });

  it("treats blank as no note", () => {
    expect(cleanNote("   ")).toBeNull();
    expect(cleanNote("")).toBeNull();
    expect(cleanNote(null)).toBeNull();
    expect(cleanNote(undefined)).toBeNull();
  });

  it("refuses notes over the limit", () => {
    expect(cleanNote("a".repeat(MAX_WORKOUT_NOTE))).toHaveLength(
      MAX_WORKOUT_NOTE,
    );
    expect(cleanNote("a".repeat(MAX_WORKOUT_NOTE + 1))).toBeUndefined();
  });
});

describe("session types", () => {
  it("accepts Pilates and strength only", () => {
    expect(sessionTypeSchema.safeParse("pilates").success).toBe(true);
    expect(sessionTypeSchema.safeParse("strength").success).toBe(true);
    expect(sessionTypeSchema.safeParse("run").success).toBe(false);
    expect(isManualSessionType("strength")).toBe(true);
    expect(isManualSessionType("other")).toBe(false);
  });
});

describe("oneSessionPerType", () => {
  it("keeps the first of each type and drops other types", () => {
    expect(
      oneSessionPerType([
        { id: "a", type: "strength", note: null },
        { id: "b", type: "pilates", note: "reformer" },
        { id: "c", type: "strength", note: "dup" },
        { id: "d", type: "run", note: null },
      ]).map((s) => s.id),
    ).toEqual(["a", "b"]);
  });
});
