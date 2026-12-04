// "More nutrients" on /stats (issue #46): daily averages of the nutrients
// stored with each meal, and how many meals had full numbers for each.
// Secondary on purpose: protein and calories stay the focus elsewhere.
// Plain code.

import {
  NUTRIENT_KEYS,
  type NutrientKey,
  type StoredNutrients,
} from "@/lib/meals/nutrients";
import { share, type Share } from "./stats";

export type NutrientLog = {
  local_date: string;
  nutrients: StoredNutrients | null;
};

export type NutrientRow = {
  key: NutrientKey;
  /** Average per day with logs; null when no meal had a number. */
  perDay: number | null;
  /** Meals with a full number for it (not missing, not partial). */
  coverage: Share;
};

export type NutrientAverages = { days: number; rows: NutrientRow[] };

const isStored = (n: unknown): n is StoredNutrients =>
  typeof n === "object" &&
  n !== null &&
  typeof (n as StoredNutrients).totals === "object" &&
  Array.isArray((n as StoredNutrients).partial);

export function nutrientAverages(logs: NutrientLog[]): NutrientAverages {
  const days = new Set(logs.map((l) => l.local_date)).size;
  const rows = NUTRIENT_KEYS.map((key): NutrientRow => {
    let sum = 0;
    let any = false;
    let full = 0;
    for (const l of logs) {
      const n = isStored(l.nutrients) ? l.nutrients : null;
      const v = n?.totals[key];
      if (typeof v !== "number") continue;
      sum += v;
      any = true;
      if (!n!.partial.includes(key)) full += 1;
    }
    const avg = any && days ? sum / days : null;
    return {
      key,
      perDay:
        avg === null
          ? null
          : key === "sodium_mg"
            ? Math.round(avg)
            : Math.round(avg * 10) / 10,
      coverage: share(full, logs.length),
    };
  });
  return { days, rows };
}
