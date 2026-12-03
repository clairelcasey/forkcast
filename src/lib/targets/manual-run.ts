// Manual run entry ("I ran 6.2 miles"): plain, tested code.

export const METERS_PER_MILE = 1609.344;

export type DistanceUnit = "mi" | "km";

/** Longest manual run accepted, in the entry unit (catches typos). */
const MAX_DISTANCE = { mi: 100, km: 160 } as const;
const MIN_DISTANCE = 0.1;

export const distanceUnit = (units: "imperial" | "metric"): DistanceUnit =>
  units === "metric" ? "km" : "mi";

/**
 * A typed distance ("6.2", "6,2", " 13.1 ") in meters, or null if it isn't a
 * plausible run.
 */
export function parseDistance(
  input: string,
  unit: DistanceUnit,
): number | null {
  const text = input.trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(text)) return null;
  const value = Number(text);
  if (value < MIN_DISTANCE || value > MAX_DISTANCE[unit]) return null;
  return Math.round(unit === "mi" ? value * METERS_PER_MILE : value * 1000);
}

/** Meters shown in the user's unit, e.g. "6.2 mi". */
export function formatRunDistance(meters: number, unit: DistanceUnit): string {
  const value = unit === "mi" ? meters / METERS_PER_MILE : meters / 1000;
  return `${value.toFixed(1)} ${unit}`;
}

/**
 * Calories burned running, about 1 kcal per kg of body weight per km (a
 * common rule of thumb). Null without a weight. The day's target adds only a
 * share of this (RUN_CALORIE_SHARE), as for Strava's estimate.
 */
export function runCaloriesEstimate(
  distanceM: number,
  weightKg: number | null,
): number | null {
  if (weightKg === null || !(weightKg > 0)) return null;
  return Math.round((distanceM / 1000) * weightKg);
}
