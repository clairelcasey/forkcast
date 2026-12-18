import { describe, expect, it } from "vitest";
import {
  addDays,
  atSameTimeOn,
  dayHref,
  dayLabel,
  isLoggableDate,
  isReadableDate,
  zonedTime,
} from "./days";

const TODAY = "2026-12-03";

describe("addDays", () => {
  it("crosses months, years and DST", () => {
    expect(addDays("2026-12-01", -1)).toBe("2026-11-30");
    expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
    expect(addDays("2026-11-02", -1)).toBe("2026-11-01");
  });
});

describe("isLoggableDate", () => {
  it("allows today back to 7 days ago", () => {
    expect(isLoggableDate(TODAY, TODAY)).toBe(true);
    expect(isLoggableDate("2026-11-26", TODAY)).toBe(true);
  });

  it("rejects the future, older dates and malformed input", () => {
    for (const bad of [
      "2026-12-04",
      "2026-11-25",
      "2026-11-31",
      "12/03/2026",
      "",
      null,
      42,
    ]) {
      expect(isLoggableDate(bad, TODAY)).toBe(false);
    }
  });
});

describe("dayLabel", () => {
  it("names today and yesterday, dates otherwise", () => {
    expect(dayLabel(TODAY, TODAY)).toBe("Today");
    expect(dayLabel("2026-12-02", TODAY)).toBe("Yesterday");
    expect(dayLabel("2026-11-30", TODAY)).toBe("Mon, Nov 30");
  });
});

describe("dayHref", () => {
  it("links today to the plain home page and other days by date", () => {
    expect(dayHref(TODAY, TODAY)).toBe("/");
    expect(dayHref("2026-12-01", TODAY)).toBe("/?day=2026-12-01");
  });
});

describe("zonedTime", () => {
  it("converts New York wall time to UTC, across DST", () => {
    expect(
      zonedTime("2026-12-02", 8, 0, "America/New_York").toISOString(),
    ).toBe("2026-12-02T13:00:00.000Z");
    expect(
      zonedTime("2026-07-01", 8, 0, "America/New_York").toISOString(),
    ).toBe("2026-07-01T12:00:00.000Z");
  });
});

describe("atSameTimeOn", () => {
  const tz = "America/New_York";
  it("keeps the local time of day on the new date", () => {
    // 7:30pm Dec 3 in New York → 7:30pm Dec 1.
    const at = new Date("2026-12-04T00:30:00Z");
    expect(atSameTimeOn(at, "2026-12-01", tz).toISOString()).toBe(
      "2026-12-02T00:30:00.000Z",
    );
  });

  it("is unchanged when already on that date", () => {
    const at = new Date("2026-12-03T15:00:00Z");
    expect(atSameTimeOn(at, "2026-12-03", tz)).toBe(at);
  });
});

describe("isReadableDate", () => {
  it("accepts any real past day", () => {
    expect(isReadableDate(TODAY, TODAY)).toBe(true);
    expect(isReadableDate("2026-01-15", TODAY)).toBe(true);
  });
  it("refuses future, malformed and very old days", () => {
    for (const bad of ["2099-01-01", "2026-02-30", "26-01-01", "2019-12-31"]) {
      expect(isReadableDate(bad, TODAY)).toBe(false);
    }
  });
});
