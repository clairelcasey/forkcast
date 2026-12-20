"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { isLoggableDate } from "@/lib/meals/days";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { localDate } from "@/lib/targets/targets";
import { timeZoneSchema } from "@/lib/time/time-zone";
import { moveMeals, saveTimeZone } from "@/server/time-zone";

async function profileOf(userId: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("profiles")
    .select("timezone, timezone_auto, is_demo")
    .eq("user_id", userId)
    .maybeSingle();
  return data;
}

/**
 * The phone's time zone, from the home screen. Saved only while the profile
 * follows the phone and it differs; the demo account keeps its own.
 */
export async function syncDeviceTimeZone(
  timeZone: string,
): Promise<{ changed: boolean }> {
  const parsed = timeZoneSchema.safeParse(timeZone);
  if (!parsed.success) return { changed: false };
  const user = await getCurrentUser();
  if (!user) return { changed: false };
  const profile = await profileOf(user.id);
  if (
    !profile ||
    profile.is_demo ||
    !profile.timezone_auto ||
    profile.timezone === parsed.data
  )
    return { changed: false };
  await saveTimeZone(user.id, parsed.data, true);
  refresh();
  return { changed: true };
}

/** Chosen on /account: a zone (stops following the phone) or the phone's own. */
export async function setTimeZone(input: {
  timeZone: string;
  followPhone: boolean;
}): Promise<{ error?: string }> {
  const parsed = timeZoneSchema.safeParse(input.timeZone);
  if (!parsed.success) return { error: "Pick a time zone from the list." };
  const user = await getCurrentUser();
  if (!user) return { error: "Sign in again to save." };
  try {
    await saveTimeZone(user.id, parsed.data, input.followPhone);
  } catch {
    return { error: "Couldn't save. Try again." };
  }
  refresh();
  return {};
}

const movesSchema = z
  .array(z.object({ id: z.uuid(), day: z.string() }))
  .min(1)
  .max(50);

/** Moves meals filed under the wrong day (listed on /account). */
export async function moveMealsToDays(
  moves: { id: string; day: string }[],
): Promise<{ error?: string; moved?: number }> {
  const parsed = movesSchema.safeParse(moves);
  if (!parsed.success)
    return { error: "Couldn't move them. Refresh and try again." };
  const user = await getCurrentUser();
  if (!user) return { error: "Sign in again." };
  const profile = await profileOf(user.id);
  if (!profile) return { error: "Couldn't move them. Try again." };
  const today = localDate(new Date(), profile.timezone);
  if (parsed.data.some((m) => !isLoggableDate(m.day, today)))
    return { error: "Those days are out of range. Refresh and try again." };
  try {
    const { moved } = await moveMeals(user.id, profile.timezone, parsed.data);
    refresh();
    return { moved: moved.length };
  } catch {
    return { error: "Couldn't move them. Try again." };
  }
}
