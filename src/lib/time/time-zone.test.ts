import { describe, expect, it } from "vitest";
import {
  canonicalTimeZone,
  localClock,
  misdatedLogs,
  timeZoneSchema,
} from "./time-zone";

describe("canonicalTimeZone", () => {
  it("accepts IANA names in any case and refuses the rest", () => {
    expect(canonicalTimeZone("America/Los_Angeles")).toBe(
      "America/Los_Angeles",
    );
    expect(canonicalTimeZone(" america/los_angeles ")).toBe(
      "America/Los_Angeles",
    );
    expect(canonicalTimeZone("Pacific Time")).toBeNull();
    expect(canonicalTimeZone("")).toBeNull();
    expect(canonicalTimeZone(42)).toBeNull();
  });
  it("is what the schema returns", () => {
    expect(timeZoneSchema.parse("europe/london")).toBe("Europe/London");
    expect(timeZoneSchema.safeParse("Mars/Base").success).toBe(false);
  });
});

describe("localClock", () => {
  it("shows the time in the zone", () => {
    const at = new Date("2026-12-19T05:36:00Z");
    expect(localClock(at, "America/Los_Angeles")).toBe("9:36 PM");
    expect(localClock(at, "America/New_York")).toBe("12:36 AM");
  });
});

describe("misdatedLogs", () => {
  // Made-up logs (rule 8): dinners filed while the profile was on New York time.
  const logs = [
    // 9:36 PM Pacific on Dec 18, filed as Dec 19.
    { id: "a", local_date: "2026-12-19", logged_at: "2026-12-19T05:36:00Z" },
    // Lunch: same day either way.
    { id: "b", local_date: "2026-12-19", logged_at: "2026-12-19T20:00:00Z" },
    // Too old to move (day before the window).
    { id: "c", local_date: "2026-12-12", logged_at: "2026-12-12T05:00:00Z" },
  ];
  it("finds logs whose day differs in the new time zone", () => {
    expect(misdatedLogs(logs, "America/Los_Angeles", "2026-12-20", 7)).toEqual([
      { id: "a", from: "2026-12-19", to: "2026-12-18" },
    ]);
  });
  it("finds nothing when the zone matches", () => {
    expect(misdatedLogs(logs, "America/New_York", "2026-12-20", 7)).toEqual([]);
  });
});
