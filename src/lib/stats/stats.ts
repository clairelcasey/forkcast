import { calorieChange, HEAVY_EDIT_CHANGE } from "@/lib/meals/edits";

// AI quality and cost numbers for the /stats view, from the user's own
// meal_logs and ai_calls rows. Plain code so it can be tested.

export type StatsLog = {
  id: string;
  logged_at: string;
  input_text: string | null;
  source: "ai" | "cache" | "manual" | "label";
  calories: number;
  protein_g: number;
  parsed_source: "ai" | "cache" | null;
  parsed_calories: number | null;
  parsed_protein_g: number | null;
  edited: boolean | null;
  parse_ms: number | null;
};

export type StatsCall = {
  cost_usd: number | null;
  latency_ms: number | null;
  cache_hit: boolean | null;
  error: string | null;
};

/** A share with what it was computed from; null rate when there's no data. */
export type Share = { count: number; total: number; rate: number | null };

export type Latency = { n: number; p50: number | null; p95: number | null };

export type CandidateCase = {
  id: string;
  loggedAt: string;
  inputText: string | null;
  parsedSource: "ai" | "cache";
  parsed: { calories: number; protein_g: number };
  saved: { calories: number; protein_g: number };
  /** Relative calorie change, e.g. 0.4 = 40%. */
  change: number;
};

export type Stats = {
  logs: number;
  calls: { total: number; errors: number; costUsd: number };
  /** AI spend per logged meal (all sources). */
  costPerLog: number | null;
  /** Logs served from a saved meal, without an AI call. */
  cacheHitRate: Share;
  /** Claude calls that read the prompt cache. */
  promptCacheShare: Share;
  editRate: { ai: Share; cache: Share };
  /** Typing → confirm card, per card source. */
  cardLatency: { ai: Latency; cache: Latency };
  /** One Claude call. */
  callLatency: Latency;
  /** Heavily edited cards, biggest change first. */
  candidates: CandidateCase[];
};

export function share(count: number, total: number): Share {
  return { count, total, rate: total === 0 ? null : count / total };
}

/** Nearest-rank percentile (p in 0–100) of unsorted values. */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1];
}

export function latency(values: (number | null)[]): Latency {
  const known = values.filter((v): v is number => v !== null);
  return {
    n: known.length,
    p50: percentile(known, 50),
    p95: percentile(known, 95),
  };
}

export function computeStats(logs: StatsLog[], calls: StatsCall[]): Stats {
  const costUsd = calls.reduce((sum, c) => sum + (Number(c.cost_usd) || 0), 0);
  const carded = (src: "ai" | "cache") =>
    logs.filter((l) => l.parsed_source === src && l.edited !== null);
  const aiCards = carded("ai");
  const cacheCards = carded("cache");

  const candidates: CandidateCase[] = [];
  for (const l of [...aiCards, ...cacheCards]) {
    if (!l.edited || l.parsed_calories === null) continue;
    const change = calorieChange(Number(l.parsed_calories), Number(l.calories));
    if (change <= HEAVY_EDIT_CHANGE) continue;
    candidates.push({
      id: l.id,
      loggedAt: l.logged_at,
      inputText: l.input_text,
      parsedSource: l.parsed_source as "ai" | "cache",
      parsed: {
        calories: Number(l.parsed_calories),
        protein_g: Number(l.parsed_protein_g ?? 0),
      },
      saved: { calories: Number(l.calories), protein_g: Number(l.protein_g) },
      change,
    });
  }
  candidates.sort((a, b) => b.change - a.change);

  return {
    logs: logs.length,
    calls: {
      total: calls.length,
      errors: calls.filter((c) => c.error).length,
      costUsd,
    },
    costPerLog: logs.length === 0 ? null : costUsd / logs.length,
    cacheHitRate: share(
      logs.filter((l) => l.source === "cache").length,
      logs.length,
    ),
    promptCacheShare: share(
      calls.filter((c) => c.cache_hit).length,
      calls.length,
    ),
    editRate: {
      ai: share(aiCards.filter((l) => l.edited).length, aiCards.length),
      cache: share(
        cacheCards.filter((l) => l.edited).length,
        cacheCards.length,
      ),
    },
    cardLatency: {
      ai: latency(aiCards.map((l) => l.parse_ms)),
      cache: latency(cacheCards.map((l) => l.parse_ms)),
    },
    callLatency: latency(calls.map((c) => c.latency_ms)),
    candidates,
  };
}
