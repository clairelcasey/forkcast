import type { SupabaseClient } from "@supabase/supabase-js";
import { mealMatchKey } from "@/lib/meals/normalize";
import type { Database } from "@/lib/supabase/database.types";
import { localDate } from "@/lib/targets/targets";
import { buildDemoData, DEMO_TIMEZONE } from "./data";
import { storedNutrients } from "@/lib/meals/nutrients";

// Replaces a demo account's data with fresh fake data. Runs as the demo user
// (their own session, under RLS; no service role), from the seed script or
// the demo sign-in. Refuses any account not marked is_demo, so it can never
// wipe a real account.

export class NotDemoAccountError extends Error {
  constructor() {
    super("Not a demo account (profiles.is_demo is false). Nothing changed.");
  }
}

/** Tables cleared before a reseed, children first. */
const USER_TABLES = [
  "meal_logs",
  "saved_meals",
  "recipes",
  "workouts",
  "weigh_ins",
  "skin_logs",
  "day_targets",
  "ai_calls",
  "foods",
  "places",
  "eval_cases",
  "strava_connections",
] as const;

export async function seedDemoAccount(
  supabase: SupabaseClient<Database>,
  userId: string,
  now = new Date(),
): Promise<{ logs: number; workouts: number; weighIns: number }> {
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("is_demo")
    .eq("user_id", userId)
    .maybeSingle();
  if (profileError) throw new Error(`profile: ${profileError.code}`);
  if (!profile?.is_demo) throw new NotDemoAccountError();

  const check = (what: string, error: { code: string } | null) => {
    if (error) throw new Error(`${what}: ${error.code}`);
  };

  for (const table of USER_TABLES) {
    const { error } = await supabase.from(table).delete().eq("user_id", userId);
    check(`clear ${table}`, error);
  }

  const data = buildDemoData(now, localDate(now, DEMO_TIMEZONE));

  const { error: updateError } = await supabase
    .from("profiles")
    .update(data.profile)
    .eq("user_id", userId);
  check("profile update", updateError);

  const mealIds = new Map(
    data.savedMeals.map((m) => [m.key, crypto.randomUUID()]),
  );
  const { error: mealsError } = await supabase.from("saved_meals").insert(
    data.savedMeals.map((m) => ({
      id: mealIds.get(m.key)!,
      user_id: userId,
      name: m.name,
      nickname: m.nickname,
      match_key: mealMatchKey(m.name),
      items: m.items,
      calories: m.calories,
      protein_g: m.protein_g,
      use_count: m.useCount,
      last_used_at: m.lastUsedAt,
    })),
  );
  check("saved_meals", mealsError);

  const { error: logsError } = await supabase.from("meal_logs").insert(
    data.logs.map((l) => ({
      user_id: userId,
      client_id: crypto.randomUUID(),
      logged_at: l.loggedAt,
      timezone: DEMO_TIMEZONE,
      local_date: l.localDate,
      saved_meal_id: mealIds.get(l.mealKey) ?? null,
      input_text: l.inputText,
      items: l.items,
      calories: l.calories,
      protein_g: l.protein_g,
      nutrients: storedNutrients(l.items),
      source: l.source,
      confidence: "medium",
      ...(l.parsed
        ? {
            parsed_source: l.parsed.source,
            parsed_items: l.parsed.items,
            parsed_calories: l.parsed.calories,
            parsed_protein_g: l.parsed.protein_g,
            edited: l.parsed.edited,
            parse_ms: l.parsed.ms,
          }
        : {}),
    })),
  );
  check("meal_logs", logsError);

  const { error: workoutsError } = await supabase.from("workouts").insert(
    data.workouts.map((w) => ({
      user_id: userId,
      type: w.type,
      started_at: w.startedAt,
      local_date: w.localDate,
      distance_m: w.distanceM,
      duration_s: w.durationS,
      calories_estimate: w.caloriesEstimate,
      source: "manual",
    })),
  );
  check("workouts", workoutsError);

  const { error: weighInsError } = await supabase.from("weigh_ins").insert(
    data.weighIns.map((w) => ({
      user_id: userId,
      measured_at: w.measuredAt,
      weight_kg: w.weightKg,
    })),
  );
  check("weigh_ins", weighInsError);

  const { error: callsError } = await supabase.from("ai_calls").insert(
    data.aiCalls.map((c) => ({
      user_id: userId,
      purpose: c.purpose,
      model: c.model,
      input_tokens: c.inputTokens,
      output_tokens: c.outputTokens,
      cache_read_tokens: c.cacheReadTokens,
      cache_write_tokens: c.cacheWriteTokens,
      cost_usd: c.costUsd,
      latency_ms: c.latencyMs,
      cache_hit: c.cacheHit,
      created_at: c.createdAt,
    })),
  );
  check("ai_calls", callsError);

  return {
    logs: data.logs.length,
    workouts: data.workouts.length,
    weighIns: data.weighIns.length,
  };
}
