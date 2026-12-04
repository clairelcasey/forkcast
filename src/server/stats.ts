import "server-only";
import { createClient } from "@/lib/supabase/server";
import {
  computeStats,
  type Stats,
  type StatsCall,
  type StatsLog,
} from "@/lib/stats/stats";
import {
  nutrientAverages,
  type NutrientAverages,
  type NutrientLog,
} from "@/lib/stats/nutrients";

export const STATS_RANGES = { "7d": 7, "30d": 30, all: null } as const;
export type StatsRange = keyof typeof STATS_RANGES;

const PAGE = 1000;
/** Upper bound on rows read per table (one user; far above real use). */
const MAX_ROWS = 20_000;

/** Reads every page of a query (PostgREST returns at most 1000 rows). */
async function readAll<T>(
  page: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: { code: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(`stats query failed: ${error.code}`);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

/**
 * The /stats numbers for one user, from their own meal_logs and ai_calls
 * (as the user, under RLS; no service role).
 */
export async function statsFor(
  userId: string,
  range: StatsRange,
): Promise<Stats & { nutrients: NutrientAverages }> {
  const supabase = await createClient();
  const days = STATS_RANGES[range];
  const since =
    days === null
      ? "1970-01-01T00:00:00Z"
      : new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

  const [logs, calls] = await Promise.all([
    readAll((from, to) =>
      supabase
        .from("meal_logs")
        .select(
          "id, logged_at, local_date, input_text, source, calories, protein_g, parsed_source, parsed_calories, parsed_protein_g, edited, parse_ms, nutrients",
        )
        .eq("user_id", userId)
        .gte("logged_at", since)
        .order("logged_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    readAll((from, to) =>
      supabase
        .from("ai_calls")
        .select("cost_usd, latency_ms, cache_hit, error")
        .eq("user_id", userId)
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
  ]);
  return {
    ...computeStats(logs as StatsLog[], calls as StatsCall[]),
    nutrients: nutrientAverages(logs as unknown as NutrientLog[]),
  };
}
