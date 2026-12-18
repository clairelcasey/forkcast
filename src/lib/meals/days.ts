// Which day a meal belongs to, and moving between days. Plain, tested code.
// Dates are local calendar dates (YYYY-MM-DD) in the user's time zone.

import { localDate } from "@/lib/targets/targets";

/** How far back meals can be viewed, logged or moved (days before today). */
export const MAX_DAYS_BACK = 7;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Date-only arithmetic in UTC avoids DST edge cases. */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function earliestDate(today: string): string {
  return addDays(today, -MAX_DAYS_BACK);
}

/** The home page for a day: "/" for today, "/?day=YYYY-MM-DD" otherwise. */
export function dayHref(date: string, today: string): string {
  return date === today ? "/" : `/?day=${date}`;
}

/** A real calendar date from today back to MAX_DAYS_BACK days ago. */
export function isLoggableDate(date: unknown, today: string): date is string {
  if (typeof date !== "string" || !DATE_RE.test(date)) return false;
  // Rejects 2026-02-30 and the like.
  if (addDays(date, 0) !== date) return false;
  return date <= today && date >= earliestDate(today);
}

/** Earliest day the connector reads (#86): before any real log. */
export const EARLIEST_READABLE_DATE = "2020-01-01";

/**
 * A real date up to today, for reading history (#86). Unlike
 * isLoggableDate, there's no 7-day window: logging stays within it, but any
 * past day can be looked at.
 */
export function isReadableDate(date: unknown, today: string): date is string {
  if (typeof date !== "string" || !DATE_RE.test(date)) return false;
  if (Number.isNaN(Date.parse(`${date}T00:00:00Z`))) return false;
  if (addDays(date, 0) !== date) return false;
  return date <= today && date >= EARLIEST_READABLE_DATE;
}

/** "Today", "Yesterday", or "Mon, Nov 30". */
export function dayLabel(date: string, today: string): string {
  if (date === today) return "Today";
  if (date === addDays(today, -1)) return "Yesterday";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(`${date}T12:00:00Z`));
}

/** The UTC instant of a local wall-clock time in a time zone. */
export function zonedTime(
  date: string,
  hour: number,
  minute: number,
  timeZone: string,
): Date {
  const [y, m, d] = date.split("-").map(Number);
  const wall = Date.UTC(y, m - 1, d, hour, minute);
  const offsetAt = (t: number) => {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", {
        timeZone,
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
        .formatToParts(new Date(t))
        .map((p) => [p.type, p.value]),
    );
    const asUtc = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
    );
    return asUtc - t;
  };
  // Two passes settle DST boundaries.
  let t = wall - offsetAt(wall);
  t = wall - offsetAt(t);
  return new Date(t);
}

/**
 * When a meal moved to (or logged for) `date` happened: the same local time
 * of day as `at`, on that date. Unchanged when `at` is already on that date.
 */
export function atSameTimeOn(at: Date, date: string, timeZone: string): Date {
  if (localDate(at, timeZone) === date) return at;
  const [hour, minute] = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
  })
    .format(at)
    .split(":")
    .map(Number);
  return zonedTime(date, hour, minute, timeZone);
}
