import "server-only";
import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { publicEnv } from "@/lib/env";
import type { Database } from "./database.types";
import { scopedClient } from "./scoped";

/** A Supabase client typed with the schema (cookie- or token-based). */
export type DbClient = SupabaseClient<Database>;

// Server client for Server Components, Server Actions and route handlers.
// It acts as the signed-in user (never the service role), so RLS applies.
// Create a new one per request.
export async function createClient(): Promise<DbClient> {
  // A claude.ai connector tool call: its token's client (see ./scoped.ts).
  const scoped = scopedClient();
  if (scoped) return scoped;
  // supabase-js reads the clock (session expiry), which partial prerendering
  // forbids, so render anything that uses this client at request time.
  await connection();
  const env = publicEnv();
  const cookieStore = await cookies();

  return createServerClient<Database>(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            );
          } catch {
            // Called from a Server Component, where cookies are read-only.
            // The proxy refreshes the session, so this is safe to ignore.
          }
        },
      },
    },
  );
}

/** The verified signed-in user's id and email, or null. */
export async function getCurrentUser() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims) return null;
  return {
    id: data.claims.sub,
    email: typeof data.claims.email === "string" ? data.claims.email : null,
  };
}
