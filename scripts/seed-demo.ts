// Seeds the demo account with fresh fake data (issue #18).
//
//   pnpm seed:demo
//
// Reads NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
// DEMO_EMAIL and DEMO_PASSWORD from the environment (.env.local). Signs in as
// the demo user, creating the account on first run, and writes as that user
// under RLS: no service-role key. Refuses any account that isn't marked
// is_demo (allowed_users.is_demo before sign-up; see README).

import { createClient } from "@supabase/supabase-js";
import { NotDemoAccountError, seedDemoAccount } from "@/lib/demo/seed";
import type { Database } from "@/lib/supabase/database.types";

function env(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing ${name}. Set it in .env.local (see .env.example).`);
    process.exit(1);
  }
  return value;
}

async function main() {
  const supabase = createClient<Database>(
    env("NEXT_PUBLIC_SUPABASE_URL"),
    env("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"),
    { auth: { persistSession: false } },
  );
  const credentials = {
    email: env("DEMO_EMAIL").trim().toLowerCase(),
    password: env("DEMO_PASSWORD"),
  };

  let { data, error } = await supabase.auth.signInWithPassword(credentials);
  if (error?.code === "invalid_credentials") {
    // First run: create the account (the email must be on the allowlist
    // with is_demo = true).
    const signUp = await supabase.auth.signUp(credentials);
    if (signUp.error) {
      console.error(
        `Couldn't create the demo account: ${signUp.error.message}`,
      );
      process.exit(1);
    }
    ({ data, error } = await supabase.auth.signInWithPassword(credentials));
  }
  if (error || !data.user) {
    console.error(`Couldn't sign in as the demo user: ${error?.message}`);
    process.exit(1);
  }

  try {
    const counts = await seedDemoAccount(supabase, data.user.id);
    console.log(
      `Demo account seeded: ${counts.logs} meals, ${counts.workouts} workouts, ${counts.weighIns} weigh-ins.`,
    );
  } catch (err) {
    console.error(err instanceof NotDemoAccountError ? err.message : err);
    process.exit(1);
  } finally {
    await supabase.auth.signOut();
  }
}

void main();
