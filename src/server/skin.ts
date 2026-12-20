import "server-only";
import { addDays, atSameTimeOn } from "@/lib/meals/days";
import { createClient } from "@/lib/supabase/server";
import {
  DEFAULT_PATTERN_OPTIONS,
  patternStart,
  type PatternOptions,
  skinPatterns,
  type SkinPatterns,
} from "@/lib/skin/patterns";
import { skinRow, type SkinEntry, type SkinRow } from "@/lib/skin/skin";

// Skin log reads and writes, shared by the app (/skin) and the connector.
// Runs as the user under RLS (createClient() is the token's client inside
// connector tools); no service role.

const COLUMNS = "id, local_date, logged_at, kind, count, areas, note, via";

/** Saves one entry for `date`, at the current local time of day. */
export async function addSkinLog(
  userId: string,
  entry: SkinEntry,
  day: { date: string; timezone: string },
  via: "app" | "connector",
): Promise<SkinRow> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("skin_logs")
    .insert({
      user_id: userId,
      local_date: day.date,
      logged_at: atSameTimeOn(new Date(), day.date, day.timezone).toISOString(),
      via,
      ...skinRow(entry),
    })
    .select(COLUMNS)
    .single();
  if (error || !data) throw new Error(`skin_logs insert: ${error?.code}`);
  return data;
}

/** Entries from `from` to `to`, newest first. */
export async function skinLogs(
  userId: string,
  range: { from: string; to: string },
  limit = 200,
): Promise<SkinRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("skin_logs")
    .select(COLUMNS)
    .eq("user_id", userId)
    .gte("local_date", range.from)
    .lte("local_date", range.to)
    .order("local_date", { ascending: false })
    .order("logged_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`skin_logs select: ${error.code}`);
  return data ?? [];
}

/** Removes one of the user's entries; false when it isn't there. */
export async function deleteSkinLog(userId: string, id: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("skin_logs")
    .delete()
    .eq("user_id", userId)
    .eq("id", id)
    .select("id");
  if (error) throw new Error(`skin_logs delete: ${error.code}`);
  return (data?.length ?? 0) > 0;
}

const PAGE = 1000;
/** Upper bound on rows read (one user; far above real use). */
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
    if (error) throw new Error(`skin query: ${error.code}`);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

/** The user's first skin entry ever, or null. */
export async function firstSkinEntry(userId: string): Promise<string | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("skin_logs")
    .select("local_date")
    .eq("user_id", userId)
    .order("local_date", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`skin_logs first: ${error.code}`);
  return data?.local_date ?? null;
}

/** Foods more common before flare-ups, from the user's own logs. */
export async function getSkinPatterns(
  userId: string,
  today: string,
  options: PatternOptions = DEFAULT_PATTERN_OPTIONS,
): Promise<SkinPatterns> {
  const supabase = await createClient();
  const firstEntry = await firstSkinEntry(userId);
  const from = patternStart(today, firstEntry, options.days);
  if (!from)
    return skinPatterns({ today, firstEntry, skin: [], meals: [], options });

  const [skin, meals] = await Promise.all([
    readAll((a, b) =>
      supabase
        .from("skin_logs")
        .select("local_date, kind")
        .eq("user_id", userId)
        .gte("local_date", from)
        .lte("local_date", today)
        .order("id")
        .range(a, b),
    ),
    readAll((a, b) =>
      supabase
        .from("meal_logs")
        .select("local_date, items")
        .eq("user_id", userId)
        .gte("local_date", addDays(from, -options.lag.to))
        .lte("local_date", today)
        .order("id")
        .range(a, b),
    ),
  ]);
  return skinPatterns({ today, firstEntry, skin, meals, options });
}
