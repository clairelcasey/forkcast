// The user's time zone (profiles.timezone): which calendar day a meal, run
// or skin entry belongs to. Plain code: checking names, the local clock and
// finding logs whose day doesn't match their time in a (new) time zone.

import { z } from "zod";
import { addDays } from "@/lib/meals/days";
import { localDate } from "@/lib/targets/targets";

/** The IANA name as Intl spells it ("america/los_angeles" → "America/Los_Angeles"), or null. */
export function canonicalTimeZone(tz: unknown): string | null {
  if (typeof tz !== "string") return null;
  const name = tz.trim();
  if (!name || name.length > 64) return null;
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: name,
    }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

export const timeZoneSchema = z
  .string()
  .trim()
  .max(64)
  .transform((tz, ctx) => {
    const canonical = canonicalTimeZone(tz);
    if (!canonical) {
      ctx.addIssue({ code: "custom", message: "Unknown time zone." });
      return z.NEVER;
    }
    return canonical;
  });

/** "9:36 PM" at `at` in `timeZone`. */
export function localClock(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  }).format(at);
}

export type DatedLog = { id: string; local_date: string; logged_at: string };

export type MisdatedLog = { id: string; from: string; to: string };

/**
 * Logs from the last `daysBack` days whose day doesn't match the day they
 * were eaten in `timeZone` (e.g. a 9:30 PM dinner filed under the next day
 * while the profile was on another time zone). Only days still loggable on
 * both ends are offered.
 */
export function misdatedLogs(
  logs: DatedLog[],
  timeZone: string,
  today: string,
  daysBack: number,
): MisdatedLog[] {
  const earliest = addDays(today, -daysBack);
  const out: MisdatedLog[] = [];
  for (const log of logs) {
    const eaten = localDate(new Date(log.logged_at), timeZone);
    if (eaten === log.local_date) continue;
    if (log.local_date < earliest || eaten < earliest) continue;
    if (log.local_date > today || eaten > today) continue;
    out.push({ id: log.id, from: log.local_date, to: eaten });
  }
  return out;
}
