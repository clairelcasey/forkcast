// Fake data for the demo account (issue #18). Everything here is made up
// (CLAUDE.md rule 8): generic home meals with invented numbers, invented
// runs and weigh-ins. Deterministic for a given date, so a reseed on the same
// day looks the same.

import { costUsd, PARSER_MODEL } from "@/ai/models";
import { addDays, zonedTime } from "@/lib/meals/days";
import { mealTotals } from "@/lib/meals/meal-math";
import type { MealItem } from "@/lib/meals/item-schema";
import { METERS_PER_MILE, runCaloriesEstimate } from "@/lib/targets/manual-run";

export const DEMO_DAYS = 14;
export const DEMO_TIMEZONE = "America/New_York";

type Slot = "breakfast" | "lunch" | "dinner" | "snack";

type MealDef = {
  key: string;
  name: string;
  nickname?: string;
  slot: Slot;
  items: [
    name: string,
    quantity: string,
    calories: number,
    protein: number,
    fiber: number,
  ][];
};

/** Made-up home meals; numbers are invented, not from any brand. */
const MEALS: MealDef[] = [
  {
    key: "oats",
    name: "overnight oats with berries",
    nickname: "oats",
    slot: "breakfast",
    items: [
      ["Rolled oats", "1/2 cup", 150, 5, 4],
      ["Greek yogurt", "3/4 cup", 100, 17, 0],
      ["Blueberries", "1/2 cup", 42, 0.5, 1.8],
    ],
  },
  {
    key: "eggs",
    name: "two eggs on toast",
    slot: "breakfast",
    items: [
      ["Eggs", "2 large", 144, 12.6, 0],
      ["Sourdough toast", "1 slice", 120, 4.5, 1],
      ["Butter", "1 tsp", 34, 0, 0],
    ],
  },
  {
    key: "bowl",
    name: "chicken grain bowl",
    nickname: "usual bowl",
    slot: "lunch",
    items: [
      ["Grilled chicken", "4 oz", 187, 35, 0],
      ["Brown rice", "1 cup", 216, 5, 3.5],
      ["Roasted vegetables", "1 cup", 80, 3, 4],
      ["Tahini dressing", "2 tbsp", 120, 3, 1.4],
    ],
  },
  {
    key: "sandwich",
    name: "turkey sandwich and an apple",
    slot: "lunch",
    items: [
      ["Turkey sandwich", "1 sandwich", 360, 24, 4],
      ["Apple", "1 medium", 95, 0.5, 4.4],
    ],
  },
  {
    key: "soup",
    name: "lentil soup with bread",
    slot: "lunch",
    items: [
      ["Lentil soup", "1 1/2 cups", 270, 16, 9],
      ["Whole wheat bread", "1 slice", 110, 4, 2],
    ],
  },
  {
    key: "salmon",
    name: "salmon, potatoes and greens",
    slot: "dinner",
    items: [
      ["Baked salmon", "5 oz", 290, 31, 0],
      ["Roasted potatoes", "1 cup", 190, 4, 3],
      ["Green salad", "1 bowl", 60, 2, 2],
    ],
  },
  {
    key: "pasta",
    name: "pasta with turkey meatballs",
    slot: "dinner",
    items: [
      ["Pasta", "1 1/2 cups", 320, 12, 3.8],
      ["Turkey meatballs", "4 meatballs", 260, 24, 1],
      ["Marinara", "1/2 cup", 70, 2, 2.5],
    ],
  },
  {
    key: "tofu",
    name: "tofu stir fry with rice",
    slot: "dinner",
    items: [
      ["Tofu", "6 oz", 180, 18, 1.5],
      ["Stir-fried vegetables", "1 1/2 cups", 90, 4, 4],
      ["White rice", "1 cup", 205, 4, 0.6],
      ["Stir-fry sauce", "2 tbsp", 60, 1, 0],
    ],
  },
  {
    key: "shake",
    name: "protein shake",
    slot: "snack",
    items: [["Protein shake with milk", "1 shake", 250, 30, 1]],
  },
  {
    key: "applepb",
    name: "apple and peanut butter",
    slot: "snack",
    items: [
      ["Apple", "1 medium", 95, 0.5, 4.4],
      ["Peanut butter", "2 tbsp", 190, 8, 1.6],
    ],
  },
];

const SLOT_TIME: Record<Slot, [hour: number, minute: number]> = {
  breakfast: [8, 5],
  lunch: [12, 40],
  snack: [15, 30],
  dinner: [19, 10],
};

export type DemoSavedMeal = {
  key: string;
  name: string;
  nickname: string | null;
  items: MealItem[];
  calories: number;
  protein_g: number;
  useCount: number;
  lastUsedAt: string | null;
};

export type DemoLog = {
  mealKey: string;
  loggedAt: string;
  localDate: string;
  inputText: string;
  items: MealItem[];
  calories: number;
  protein_g: number;
  source: "ai" | "cache" | "manual";
  /** The card as first shown, for edit tracking; null for one-tap logs. */
  parsed: {
    source: "ai" | "cache";
    items: MealItem[];
    calories: number;
    protein_g: number;
    edited: boolean;
    ms: number;
  } | null;
};

export type DemoWorkout = {
  type: "run" | "pilates" | "strength";
  startedAt: string;
  localDate: string;
  distanceM: number | null;
  durationS: number | null;
  caloriesEstimate: number | null;
};

export type DemoWeighIn = { measuredAt: string; weightKg: number };

export type DemoAiCall = {
  purpose: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
  latencyMs: number;
  cacheHit: boolean;
  createdAt: string;
};

export type DemoData = {
  profile: {
    display_name: string;
    timezone: string;
    units: "imperial";
    baseline_calories: number;
  };
  savedMeals: DemoSavedMeal[];
  logs: DemoLog[];
  workouts: DemoWorkout[];
  weighIns: DemoWeighIn[];
  aiCalls: DemoAiCall[];
};

/** Small seeded PRNG (mulberry32), so a reseed is repeatable. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

const toItems = (def: MealDef): MealItem[] =>
  def.items.map(([name, quantity, calories, protein_g, fiber_g]) => ({
    name,
    quantity,
    calories,
    protein_g,
    portion: 1,
    confidence: "medium",
    nutrients: { fiber_g },
  }));

/** Which meal each slot gets on day `i` (0 = oldest). */
function menu(i: number, random: () => number): Partial<Record<Slot, string>> {
  const pick = (keys: string[]) => keys[Math.floor(random() * keys.length)];
  return {
    breakfast: i % 3 === 2 ? "eggs" : "oats",
    lunch: i % 2 === 0 ? "bowl" : pick(["sandwich", "soup", "bowl"]),
    dinner: pick(["salmon", "pasta", "tofu"]),
    ...(random() < 0.6 ? { snack: pick(["shake", "applepb"]) } : {}),
  };
}

/**
 * The demo account's fake data for the DEMO_DAYS days up to `today` (local
 * date), with nothing after `now`.
 */
export function buildDemoData(now: Date, today: string): DemoData {
  const random = rng(Number(today.replaceAll("-", "")));
  const byKey = new Map(MEALS.map((m) => [m.key, m]));
  const seen = new Map<string, number>();
  const lastUsed = new Map<string, string>();
  const logs: DemoLog[] = [];
  const aiCalls: DemoAiCall[] = [];
  const workouts: DemoWorkout[] = [];
  const weighIns: DemoWeighIn[] = [];

  const start = addDays(today, -(DEMO_DAYS - 1));
  let weight = 63.4;

  for (let i = 0; i < DEMO_DAYS; i++) {
    const date = addDays(start, i);

    // Meals.
    const day = menu(i, random);
    for (const slot of ["breakfast", "lunch", "snack", "dinner"] as const) {
      const key = day[slot];
      if (!key) continue;
      const def = byKey.get(key)!;
      const [h, m] = SLOT_TIME[slot];
      const at = zonedTime(
        date,
        h,
        m + Math.floor(random() * 25),
        DEMO_TIMEZONE,
      );
      if (at > now) continue;

      const base = toItems(def);
      const count = seen.get(key) ?? 0;
      seen.set(key, count + 1);
      lastUsed.set(key, at.toISOString());
      const first = count === 0;
      let items = base;
      let edited = false;
      // A few first-time AI cards were corrected before saving: one heavily
      // (a candidate eval case in /stats), one lightly.
      if (first && key === "pasta") {
        items = base.map((it) =>
          it.name === "Pasta" ? { ...it, portion: 2 } : it,
        );
        edited = true;
      } else if (first && key === "bowl") {
        items = base.map((it) =>
          it.name === "Tahini dressing" ? { ...it, portion: 0.5 } : it,
        );
        edited = true;
      }
      const totals = mealTotals(items);
      const parsedTotals = mealTotals(base);
      const oneTap = !first && random() < 0.35;
      const ms = first
        ? 2400 + Math.floor(random() * 3200)
        : 15 + Math.floor(random() * 60);
      logs.push({
        mealKey: key,
        loggedAt: at.toISOString(),
        localDate: date,
        inputText: def.name,
        items,
        ...totals,
        source: first ? "ai" : "cache",
        parsed: oneTap
          ? null
          : {
              source: first ? "ai" : "cache",
              items: base,
              ...parsedTotals,
              edited,
              ms,
            },
      });
      if (first) {
        const split = {
          inputTokens: 220 + Math.floor(random() * 80),
          outputTokens: 60 + Math.floor(random() * 40),
          cacheReadTokens: aiCalls.length ? 1150 : 0,
          cacheWriteTokens: aiCalls.length ? 0 : 1150,
        };
        const pick = {
          inputTokens: 1400 + Math.floor(random() * 900),
          outputTokens: 110 + Math.floor(random() * 80),
          cacheReadTokens: 900,
          cacheWriteTokens: 0,
        };
        const callAt = (offsetMs: number) =>
          new Date(at.getTime() - ms + offsetMs).toISOString();
        const splitMs = 700 + Math.floor(random() * 700);
        aiCalls.push(
          {
            purpose: "meal_split",
            model: PARSER_MODEL,
            ...split,
            costUsd: costUsd(PARSER_MODEL, split),
            latencyMs: splitMs,
            cacheHit: split.cacheReadTokens > 0,
            createdAt: callAt(splitMs),
          },
          {
            purpose: "meal_pick",
            model: PARSER_MODEL,
            ...pick,
            costUsd: costUsd(PARSER_MODEL, pick),
            latencyMs: 1000 + Math.floor(random() * 1300),
            cacheHit: true,
            createdAt: callAt(ms - 100),
          },
        );
      }
    }

    // Weigh-ins every other morning, drifting down slowly.
    weight -= 0.035 + (random() - 0.5) * 0.02;
    const weighAt = zonedTime(date, 7, 10, DEMO_TIMEZONE);
    if (i % 2 === 0 && weighAt <= now) {
      const noise = (random() - 0.5) * 0.6;
      weighIns.push({
        measuredAt: weighAt.toISOString(),
        weightKg: Math.round((weight + noise) * 10) / 10,
      });
    }

    // Training: runs Tue/Thu, long run Sat, Pilates Mon/Wed, strength Fri.
    const dow = weekday(date);
    const runMiles = dow === 2 ? 4 : dow === 4 ? 5 : dow === 6 ? 10 : 0;
    const workoutAt = zonedTime(date, 6, 45, DEMO_TIMEZONE);
    if (workoutAt > now) continue;
    if (runMiles) {
      const distanceM = Math.round(runMiles * METERS_PER_MILE);
      workouts.push({
        type: "run",
        startedAt: workoutAt.toISOString(),
        localDate: date,
        distanceM,
        durationS: Math.round(runMiles * (560 + random() * 60)),
        caloriesEstimate: runCaloriesEstimate(distanceM, weight),
      });
    } else if (dow === 1 || dow === 3 || dow === 5) {
      workouts.push({
        type: dow === 5 ? "strength" : "pilates",
        startedAt: workoutAt.toISOString(),
        localDate: date,
        distanceM: null,
        durationS: 50 * 60,
        caloriesEstimate: null,
      });
    }
  }

  const savedMeals: DemoSavedMeal[] = MEALS.filter((m) => seen.has(m.key)).map(
    (def) => {
      // The saved meal keeps what was confirmed the first time.
      const firstLog = logs.find((l) => l.mealKey === def.key)!;
      return {
        key: def.key,
        name: def.name,
        nickname: def.nickname ?? null,
        items: firstLog.items,
        ...mealTotals(firstLog.items),
        useCount: seen.get(def.key)!,
        lastUsedAt: lastUsed.get(def.key) ?? null,
      };
    },
  );
  // Later logs use the saved (corrected) items.
  for (const log of logs) {
    if (log.source === "ai") continue;
    const saved = savedMeals.find((s) => s.key === log.mealKey)!;
    log.items = saved.items;
    log.calories = saved.calories;
    log.protein_g = saved.protein_g;
    if (log.parsed) {
      log.parsed = {
        ...log.parsed,
        items: saved.items,
        calories: saved.calories,
        protein_g: saved.protein_g,
      };
    }
  }

  return {
    profile: {
      display_name: "Demo",
      timezone: DEMO_TIMEZONE,
      units: "imperial",
      baseline_calories: 2000,
    },
    savedMeals,
    logs,
    workouts,
    weighIns,
    aiCalls,
  };
}
