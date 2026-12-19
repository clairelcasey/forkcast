import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { ManualSessionType } from "@/lib/workouts/manual";

/**
 * Pilates and strength sessions entered by hand: one per type per day, with
 * an optional note. Shared by the app and the connector (which runs inside
 * `runWithClient`, so `createClient()` is the token's client). Runs as the
 * user under RLS; no service role.
 */

export type ManualSession = {
  id: string;
  type: ManualSessionType;
  local_date: string;
  note: string | null;
};

/**
 * Marks a session done on `date`. Already marked: keeps that row, and
 * replaces its note when one is given. Returns the row and whether it is new.
 */
export async function saveManualSession(
  userId: string,
  input: {
    type: ManualSessionType;
    date: string;
    /** Undefined keeps an existing note; null clears it. */
    note?: string | null;
    via: "app" | "connector";
  },
): Promise<{ session: ManualSession; created: boolean }> {
  const supabase = await createClient();
  const { data: existing, error: readError } = await supabase
    .from("workouts")
    .select("id, type, local_date, note")
    .eq("user_id", userId)
    .eq("local_date", input.date)
    .eq("type", input.type)
    .eq("source", "manual")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (readError) throw new Error(`workouts read: ${readError.code}`);

  if (existing) {
    if (input.note === undefined || input.note === existing.note) {
      return { session: existing as ManualSession, created: false };
    }
    const { data, error } = await supabase
      .from("workouts")
      .update({ note: input.note })
      .eq("user_id", userId)
      .eq("id", existing.id)
      .select("id, type, local_date, note")
      .single();
    if (error || !data) throw new Error(`workouts update: ${error?.code}`);
    return { session: data as ManualSession, created: false };
  }

  const { data, error } = await supabase
    .from("workouts")
    .insert({
      user_id: userId,
      type: input.type,
      started_at: new Date().toISOString(),
      local_date: input.date,
      source: "manual",
      note: input.note ?? null,
      via: input.via,
    })
    .select("id, type, local_date, note")
    .single();
  if (error || !data) throw new Error(`workouts insert: ${error?.code}`);
  return { session: data as ManualSession, created: true };
}

/** Changes the note on one hand-entered session (null clears it). */
export async function setSessionNote(
  userId: string,
  id: string,
  note: string | null,
): Promise<boolean> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("workouts")
    .update({ note })
    .eq("user_id", userId)
    .eq("id", id)
    .eq("source", "manual")
    .in("type", ["pilates", "strength"])
    .select("id");
  if (error) throw new Error(`workouts note: ${error.code}`);
  return (data ?? []).length > 0;
}

/** Removes the day's hand-entered session of that type. */
export async function removeManualSession(
  userId: string,
  type: ManualSessionType,
  date: string,
) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("workouts")
    .delete()
    .eq("user_id", userId)
    .eq("local_date", date)
    .eq("type", type)
    .eq("source", "manual");
  if (error) throw new Error(`workouts delete: ${error.code}`);
}
