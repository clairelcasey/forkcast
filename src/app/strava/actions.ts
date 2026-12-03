"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import {
  distanceUnit,
  parseDistance,
  runCaloriesEstimate,
} from "@/lib/targets/manual-run";
import { isLoggableDate } from "@/lib/meals/days";
import { localDate } from "@/lib/targets/targets";
import { disconnectStrava, syncStrava, type SyncResult } from "@/server/strava";

export async function syncStravaNow(): Promise<SyncResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, reconnect: false, error: "Sign in again." };
  const result = await syncStrava(user.id);
  if (result.ok) refresh();
  return result;
}

export async function disconnectStravaAction() {
  const user = await getCurrentUser();
  if (!user) return;
  await disconnectStrava(user.id);
  refresh();
}

/** The day a workout button acts on: `date` if it's in the last week, else today. */
async function today(userId: string, date?: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("profiles")
    .select("timezone, units")
    .eq("user_id", userId)
    .maybeSingle();
  const now = localDate(new Date(), data?.timezone ?? "UTC");
  return {
    supabase,
    date: isLoggableDate(date, now) ? date : now,
    unit: distanceUnit(data?.units === "metric" ? "metric" : "imperial"),
  };
}

/** "I did Pilates": a manual workout for today (once per day). */
export async function logPilatesToday(day?: string) {
  const user = await getCurrentUser();
  if (!user) return;
  const { supabase, date } = await today(user.id, day);
  const { data: existing } = await supabase
    .from("workouts")
    .select("id")
    .eq("user_id", user.id)
    .eq("local_date", date)
    .eq("type", "pilates")
    .eq("source", "manual")
    .limit(1);
  if (!existing?.length) {
    await supabase.from("workouts").insert({
      user_id: user.id,
      type: "pilates",
      started_at: new Date().toISOString(),
      local_date: date,
      source: "manual",
    });
  }
  refresh();
}

export async function removePilatesToday(day?: string) {
  const user = await getCurrentUser();
  if (!user) return;
  const { supabase, date } = await today(user.id, day);
  await supabase
    .from("workouts")
    .delete()
    .eq("user_id", user.id)
    .eq("local_date", date)
    .eq("type", "pilates")
    .eq("source", "manual");
  refresh();
}

/** "I ran": a manual run for today, in the user's unit (miles or km). */
export async function logRunToday(
  distance: string,
  day?: string,
): Promise<{ error?: string }> {
  const parsed = z.string().max(20).safeParse(distance);
  if (!parsed.success) return { error: "Enter the distance." };
  const user = await getCurrentUser();
  if (!user) return { error: "Sign in again." };
  const { supabase, date, unit } = await today(user.id, day);
  const meters = parseDistance(parsed.data, unit);
  if (meters === null) {
    return {
      error: `Enter the distance in ${unit === "mi" ? "miles" : "km"}.`,
    };
  }
  // Calorie estimate from the latest weigh-in, when there is one.
  const { data: weighIn } = await supabase
    .from("weigh_ins")
    .select("weight_kg")
    .eq("user_id", user.id)
    .order("measured_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const { error } = await supabase.from("workouts").insert({
    user_id: user.id,
    type: "run",
    started_at: new Date().toISOString(),
    local_date: date,
    distance_m: meters,
    calories_estimate: runCaloriesEstimate(
      meters,
      weighIn ? Number(weighIn.weight_kg) : null,
    ),
    source: "manual",
  });
  if (error) return { error: "Couldn't save. Try again." };
  refresh();
  return {};
}

/** Removes one of today's manual runs. */
export async function removeManualRun(id: string) {
  const parsed = z.uuid().safeParse(id);
  if (!parsed.success) return;
  const user = await getCurrentUser();
  if (!user) return;
  const supabase = await createClient();
  await supabase
    .from("workouts")
    .delete()
    .eq("user_id", user.id)
    .eq("id", parsed.data)
    .eq("type", "run")
    .eq("source", "manual");
  refresh();
}
