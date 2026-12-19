// Skin log entries (pimples, breakouts, notes), shared by the app and the
// claude.ai connector. Plain code: validation and the text shown for an
// entry. Stored in public.skin_logs under RLS.

import { z } from "zod";

export const SKIN_KINDS = ["pimple", "breakout", "note"] as const;
export type SkinKind = (typeof SKIN_KINDS)[number];

export const SKIN_AREAS = [
  "forehead",
  "nose",
  "cheeks",
  "chin",
  "jaw",
  "neck",
  "chest",
  "back",
  "other",
] as const;
export type SkinArea = (typeof SKIN_AREAS)[number];

export const MAX_SKIN_NOTE = 500;
export const MAX_SKIN_COUNT = 50;

export const KIND_LABELS: Record<SkinKind, string> = {
  pimple: "Pimple",
  breakout: "Breakout",
  note: "Note",
};

/** Kinds that count as a flare-up in the patterns view. */
export const isFlare = (kind: string) =>
  kind === "pimple" || kind === "breakout";

/** One new entry, as the app form or the connector sends it. */
export const skinEntrySchema = z
  .object({
    kind: z.enum(SKIN_KINDS),
    count: z.number().int().min(1).max(MAX_SKIN_COUNT).optional(),
    areas: z
      .array(z.enum(SKIN_AREAS))
      .max(SKIN_AREAS.length)
      .default([])
      .transform((a) => [...new Set(a)]),
    note: z
      .string()
      .trim()
      .max(MAX_SKIN_NOTE)
      .optional()
      .transform((n) => (n ? n : undefined)),
  })
  .refine((e) => e.kind !== "note" || e.note !== undefined, {
    message: "Add the note.",
    path: ["note"],
  });

export type SkinEntryInput = z.input<typeof skinEntrySchema>;
export type SkinEntry = z.output<typeof skinEntrySchema>;

export type SkinRow = {
  id: string;
  local_date: string;
  logged_at: string;
  kind: string;
  count: number | null;
  areas: string[];
  note: string | null;
  via?: string;
};

/** Row columns for an entry (count only for pimples). */
export function skinRow(entry: SkinEntry) {
  return {
    kind: entry.kind,
    count: entry.kind === "pimple" ? (entry.count ?? null) : null,
    areas: entry.kind === "note" ? [] : entry.areas,
    note: entry.note ?? null,
  };
}

/** "2 pimples (chin, jaw): after the gym", "Breakout", "Note: slept badly". */
export function skinText(
  row: Omit<SkinRow, "id" | "local_date" | "logged_at">,
) {
  let head: string;
  if (row.kind === "pimple") {
    const n = row.count ?? 1;
    head = row.count ? `${n} pimple${n === 1 ? "" : "s"}` : "Pimple";
  } else {
    head = KIND_LABELS[row.kind as SkinKind] ?? "Note";
  }
  const areas = row.areas.length ? ` (${row.areas.join(", ")})` : "";
  const note = row.note ? `: ${row.note}` : "";
  return `${head}${areas}${note}`;
}
