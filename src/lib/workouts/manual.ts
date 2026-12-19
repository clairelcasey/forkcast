// Pilates and strength sessions entered by hand (plain, tested code).
//
// A session is one row in `workouts` per type per day (it only sets the day
// type), with an optional short note in the user's own words. The note is
// private: it never goes into a connector answer (CLAUDE.md rule 3).
//
// Exercises, machines and weights are a later, separate layer (docs/spec.md,
// "Strength details"): sets will hang off the session row, so this stays.

import { z } from "zod";

export const MANUAL_SESSION_TYPES = ["pilates", "strength"] as const;
export type ManualSessionType = (typeof MANUAL_SESSION_TYPES)[number];

export const MAX_WORKOUT_NOTE = 200;

export const SESSION_LABELS: Record<ManualSessionType, string> = {
  pilates: "Pilates",
  strength: "Strength",
};

/** Button text in the app. */
export const SESSION_BUTTONS: Record<ManualSessionType, string> = {
  pilates: "I did Pilates",
  strength: "I did strength",
};

/** recent_logs text: the kind of session only, never the note (rule 3). */
export const SESSION_RECENT: Record<ManualSessionType, string> = {
  pilates: "Pilates entered by hand",
  strength: "Strength session entered by hand",
};

export const sessionTypeSchema = z.enum(MANUAL_SESSION_TYPES);

/**
 * A note as typed: trimmed, inner whitespace collapsed, blank → null.
 * Undefined when it is too long.
 */
export function cleanNote(input: string | null | undefined) {
  const text = (input ?? "").replace(/\s+/g, " ").trim();
  if (!text) return null;
  if (text.length > MAX_WORKOUT_NOTE) return undefined;
  return text;
}

export const isManualSessionType = (type: string): type is ManualSessionType =>
  (MANUAL_SESSION_TYPES as readonly string[]).includes(type);

/**
 * The first hand-entered session of each type, in order (older rows may hold
 * a double-tapped duplicate). Other workout types are dropped.
 */
export function oneSessionPerType<
  T extends { type: string; note: string | null },
>(rows: T[]): (T & { type: ManualSessionType })[] {
  const seen = new Set<string>();
  const out: (T & { type: ManualSessionType })[] = [];
  for (const row of rows) {
    if (!isManualSessionType(row.type) || seen.has(row.type)) continue;
    seen.add(row.type);
    out.push(row as T & { type: ManualSessionType });
  }
  return out;
}
