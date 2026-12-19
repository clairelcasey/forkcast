import "server-only";
import { addDays, atSameTimeOn } from "@/lib/meals/days";
import { createClient } from "@/lib/supabase/server";
import {
  LAG_DAYS,
  patternStart,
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

/** Foods more common before flare-ups, from the user's own logs. */
export async function getSkinPatterns(
  userId: string,
  today: string,
): Promise<SkinPatterns> {
  const supabase = await createClient();
  const { data: first, error: firstError } = await supabase
    .from("skin_logs")
    .select("local_date")
    .eq("user_id", userId)
    .order("local_date", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (firstError) throw new Error(`skin_logs first: ${firstError.code}`);
  const firstEntry = first?.local_date ?? null;
  const from = patternStart(today, firstEntry);
  if (!from) return skinPatterns({ today, firstEntry, skin: [], meals: [] });

  const [skin, meals] = await Promise.all([
    supabase
      .from("skin_logs")
      .select("local_date, kind")
      .eq("user_id", userId)
      .gte("local_date", from)
      .lte("local_date", today),
    supabase
      .from("meal_logs")
      .select("local_date, items")
      .eq("user_id", userId)
      .gte("local_date", addDays(from, -LAG_DAYS))
      .lte("local_date", today)
      .limit(2000),
  ]);
  if (skin.error) throw new Error(`skin patterns: ${skin.error.code}`);
  if (meals.error) throw new Error(`skin patterns meals: ${meals.error.code}`);
  return skinPatterns({
    today,
    firstEntry,
    skin: skin.data ?? [],
    meals: meals.data ?? [],
  });
}
