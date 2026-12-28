// The user's daily protein targets, one per day type. Plain code shared by
// the account page and the connector's set_protein_target. How a day gets its
// type stays in ./day-type.ts.

import type { DayType } from "./day-type";

export const MIN_PROTEIN_TARGET_G = 40;
export const MAX_PROTEIN_TARGET_G = 250;

/** Shown in this order on the account page and in the connector's answer. */
export const PROTEIN_DAYS: readonly { type: DayType; label: string }[] = [
  { type: "rest", label: "Rest days" },
  { type: "strength", label: "Pilates or strength days" },
  { type: "run", label: "Run days" },
  { type: "long_run", label: "Long-run days" },
];

export type ProteinTargets = Record<DayType, number>;

type ProteinColumns = {
  protein_rest_g: number;
  protein_strength_g: number;
  protein_run_g: number;
  protein_long_run_g: number;
};

export const fromProfile = (p: ProteinColumns): ProteinTargets => ({
  rest: p.protein_rest_g,
  strength: p.protein_strength_g,
  run: p.protein_run_g,
  long_run: p.protein_long_run_g,
});

export const toProfile = (t: ProteinTargets): ProteinColumns => ({
  protein_rest_g: t.rest,
  protein_strength_g: t.strength,
  protein_run_g: t.run,
  protein_long_run_g: t.long_run,
});

/** One target in whole grams; null when it isn't a number in range. */
export function parseProteinTarget(value: unknown): number | null {
  const n =
    typeof value === "string"
      ? Number(value.trim())
      : typeof value === "number"
        ? value
        : Number.NaN;
  if (!Number.isFinite(n)) return null;
  const g = Math.round(n);
  return g >= MIN_PROTEIN_TARGET_G && g <= MAX_PROTEIN_TARGET_G ? g : null;
}

/** All four targets, or null when any is missing or out of range. */
export function parseProteinTargets(
  values: Partial<Record<DayType, unknown>>,
): ProteinTargets | null {
  const rest = parseProteinTarget(values.rest);
  const strength = parseProteinTarget(values.strength);
  const run = parseProteinTarget(values.run);
  const long_run = parseProteinTarget(values.long_run);
  if (rest === null || strength === null || run === null || long_run === null)
    return null;
  return { rest, strength, run, long_run };
}

export const sameTargets = (a: ProteinTargets, b: ProteinTargets) =>
  PROTEIN_DAYS.every(({ type }) => a[type] === b[type]);

/**
 * The current targets with a change applied: `every_day` sets all four, and
 * a day type given as well wins over it.
 */
export function changeTargets(
  current: ProteinTargets,
  change: Partial<ProteinTargets> & { every_day?: number },
): ProteinTargets {
  const pick = (type: DayType) =>
    change[type] ?? change.every_day ?? current[type];
  return {
    rest: pick("rest"),
    strength: pick("strength"),
    run: pick("run"),
    long_run: pick("long_run"),
  };
}

/** "95g every day", or each day type's target. */
export function proteinTargetsText(t: ProteinTargets): string {
  if (PROTEIN_DAYS.every(({ type }) => t[type] === t.rest))
    return `${t.rest}g every day`;
  return PROTEIN_DAYS.map(
    ({ type, label }) => `${label.toLowerCase()} ${t[type]}g`,
  ).join(", ");
}
