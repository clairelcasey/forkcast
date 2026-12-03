"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { seedDemoAccount } from "@/lib/demo/seed";
import { safeConsentReturn } from "@/lib/connector/consent-path";
import { readLogParam } from "@/lib/meals/log-link";
import { createClient } from "@/lib/supabase/server";
import { demoCredentials } from "@/server/demo";

export type LoginState = { error?: string; notice?: string };

const MIN_PASSWORD_LENGTH = 8;

const credentialsSchema = z.object({
  email: z.email().transform((e) => e.trim().toLowerCase()),
  password: z.string().min(1),
});

function readCredentials(formData: FormData) {
  return credentialsSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
}

export async function signIn(
  _prev: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const creds = readCredentials(formData);
  if (!creds.success) {
    return { error: "Enter your email and password." };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(creds.data);

  if (error) {
    if (error.code === "email_not_confirmed") {
      return { error: "Confirm your email first, then sign in." };
    }
    return { error: "That email and password don't match." };
  }

  // Back to the claude.ai connector's consent page, if sign-in interrupted it.
  const next = safeConsentReturn(formData.get("next"));
  if (next) redirect(next);
  // Back to a "Log in Forkcast" line, if sign-in interrupted one.
  const log = readLogParam(formData.get("log"));
  redirect(log ? `/?log=${encodeURIComponent(log)}` : "/");
}

export async function signUp(
  _prev: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const creds = readCredentials(formData);
  if (!creds.success) {
    return { error: "Enter your email and a password." };
  }
  if (creds.data.password.length < MIN_PASSWORD_LENGTH) {
    return { error: `Use at least ${MIN_PASSWORD_LENGTH} characters.` };
  }

  const supabase = await createClient();
  // New accounts are only created for allowlisted emails (auth hook).
  const { data, error } = await supabase.auth.signUp(creds.data);

  if (error) {
    const notAllowed =
      error.status === 403 || /access list/i.test(error.message);
    if (notAllowed) return { error: "This email doesn't have access yet." };
    if (error.code === "weak_password") {
      return { error: "Pick a stronger password." };
    }
    if (error.code === "user_already_exists") {
      return { error: "That email already has an account. Sign in instead." };
    }
    return { error: "Couldn't create the account. Try again in a minute." };
  }

  // With "Confirm email" off in Supabase, sign-up returns a session directly.
  if (data.session) redirect("/");

  return { notice: "Check your email to confirm, then sign in here." };
}

/**
 * "Try the demo": signs in to the shared demo account and refreshes its fake
 * data, so every visit starts from the same two weeks.
 */
export async function signInDemo(): Promise<LoginState> {
  const credentials = demoCredentials();
  if (!credentials) return { error: "The demo isn't set up yet." };

  const supabase = await createClient();
  let { data, error } = await supabase.auth.signInWithPassword(credentials);
  if (error?.code === "invalid_credentials") {
    // First visit: create the demo account. The allowlist hook only lets
    // this email in, and its is_demo flag comes from allowed_users.
    const signUp = await supabase.auth.signUp(credentials);
    if (!signUp.error) {
      ({ data, error } = await supabase.auth.signInWithPassword(credentials));
    }
  }
  if (error || !data.user) {
    return { error: "Couldn't open the demo. Try again in a minute." };
  }
  try {
    // As the demo user, under RLS; refuses any account not marked is_demo.
    await seedDemoAccount(supabase, data.user.id);
  } catch (err) {
    console.error(
      "demo reseed failed",
      err instanceof Error ? err.message : "",
    );
  }
  redirect("/");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
