"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { isLoggableDate, MAX_DAYS_BACK } from "@/lib/meals/days";
import { skinEntrySchema, type SkinEntryInput } from "@/lib/skin/skin";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { localDate } from "@/lib/targets/targets";
import { addSkinLog, deleteSkinLog } from "@/server/skin";

/** Adds a pimple, breakout or note for today or up to 7 days back. */
export async function addSkinEntry(
  input: SkinEntryInput & { date: string },
): Promise<{ error?: string }> {
  const parsed = skinEntrySchema.safeParse(input);
  if (!parsed.success)
    return {
      error: input.kind === "note" ? "Add the note." : "Check the entry.",
    };

  const user = await getCurrentUser();
  if (!user) return { error: "Sign in again to save." };

  // Runs as the user under RLS (no service role).
  const supabase = await createClient();
  const { data: profile } = await supabase
    .from("profiles")
    .select("timezone")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!profile) return { error: "Couldn't save. Try again." };
  const today = localDate(new Date(), profile.timezone);
  if (!isLoggableDate(input.date, today))
    return { error: `Pick a day in the last ${MAX_DAYS_BACK} days.` };

  try {
    await addSkinLog(
      user.id,
      parsed.data,
      { date: input.date, timezone: profile.timezone },
      "app",
    );
  } catch {
    return { error: "Couldn't save. Try again." };
  }
  refresh();
  return {};
}

export async function removeSkinEntry(id: string): Promise<{ error?: string }> {
  if (!z.uuid().safeParse(id).success) return { error: "Couldn't remove." };
  const user = await getCurrentUser();
  if (!user) return { error: "Sign in again." };
  try {
    await deleteSkinLog(user.id, id);
  } catch {
    return { error: "Couldn't remove. Try again." };
  }
  refresh();
  return {};
}
