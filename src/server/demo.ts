import "server-only";
import { createClient } from "@/lib/supabase/server";

// The demo account: a shared login with fake data for interviews (issue
// #18). It gets a smaller AI cap, no Strava and no account deletion; the
// flag can't be changed by the user (see the demo_account migration).

/** AI meal parses per 24 hours for a demo account. */
export const DEMO_DAILY_PARSE_LIMIT = 10;

export function demoLoginConfigured(): boolean {
  return Boolean(process.env.DEMO_EMAIL && process.env.DEMO_PASSWORD);
}

export function demoCredentials() {
  const email = process.env.DEMO_EMAIL?.trim().toLowerCase();
  const password = process.env.DEMO_PASSWORD;
  return email && password ? { email, password } : null;
}

/** Whether the signed-in user's profile is the demo account. */
export async function isDemoUser(userId: string): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("profiles")
    .select("is_demo")
    .eq("user_id", userId)
    .maybeSingle();
  return data?.is_demo ?? false;
}
