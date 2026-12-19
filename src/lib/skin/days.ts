// Skin entries beside the meals: one day's entries (get_today, the home
// screen) and a range's days with flare-ups (get_history). Plain code over
// the user's own rows.

import { isFlare, skinText, type SkinRow } from "./skin";

export type SkinDayEntry = { id: string; kind: string; text: string };

export function skinDayEntries(rows: SkinRow[]): SkinDayEntry[] {
  return [...rows]
    .sort((a, b) => (a.logged_at < b.logged_at ? -1 : 1))
    .map((r) => ({ id: r.id, kind: r.kind, text: skinText(r) }));
}

/** "Skin log: 2 pimples (chin); Note: stressed", or null with no entries. */
export function skinDayLine(entries: SkinDayEntry[]): string | null {
  return entries.length
    ? `Skin log: ${entries.map((e) => e.text).join("; ")}`
    : null;
}

export type SkinHistory = {
  /** First skin entry ever, or null: before it, days say nothing about skin. */
  first_entry: string | null;
  /** Days in the range on or after the first entry. */
  days_tracked: number;
  /** Days with a pimple or breakout entry. */
  flare_up_days: number;
  /** Days with entries, newest first. */
  days: { date: string; flare_up: boolean; entries: string[] }[];
};

/** The range's skin entries by day, for get_history. */
export function skinHistory(
  range: { from: string; to: string },
  rows: SkinRow[],
  firstEntry: string | null,
): SkinHistory {
  const byDate = new Map<string, SkinRow[]>();
  for (const r of rows) {
    if (r.local_date < range.from || r.local_date > range.to) continue;
    byDate.set(r.local_date, [...(byDate.get(r.local_date) ?? []), r]);
  }
  const days = [...byDate.entries()]
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .map(([date, list]) => ({
      date,
      flare_up: list.some((r) => isFlare(r.kind)),
      entries: skinDayEntries(list).map((e) => e.text),
    }));
  const start =
    firstEntry === null || firstEntry > range.to
      ? null
      : firstEntry > range.from
        ? firstEntry
        : range.from;
  const days_tracked =
    start === null
      ? 0
      : Math.round(
          (Date.parse(`${range.to}T00:00:00Z`) -
            Date.parse(`${start}T00:00:00Z`)) /
            86_400_000,
        ) + 1;
  return {
    first_entry: firstEntry,
    days_tracked,
    flare_up_days: days.filter((d) => d.flare_up).length,
    days,
  };
}

/** Lines appended to get_history's text; empty when there's no skin log. */
export function skinHistoryLines(h: SkinHistory): string[] {
  if (h.first_entry === null) return [];
  if (h.days_tracked === 0)
    return [`Skin log: started ${h.first_entry}, after this range.`];
  const lines = [
    `Skin log: a pimple or breakout on ${h.flare_up_days} of ${h.days_tracked} days (log started ${h.first_entry}; days without an entry count as clear).`,
  ];
  for (const d of h.days) lines.push(`${d.date}: ${d.entries.join("; ")}`);
  return lines;
}
