import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import type { AuthInfo } from "@modelcontextprotocol/server";
import { publicEnv } from "@/lib/env";
import type { DbClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/database.types";

// The claude.ai connector signs in through the Supabase OAuth 2.1 server, so
// its bearer token is an ordinary Supabase user token. Every query below runs
// as that user under RLS: no service role.

/** Supabase's auth server (the OAuth issuer) for this project. */
export function authServerUrl(): string {
  return new URL("/auth/v1", publicEnv().NEXT_PUBLIC_SUPABASE_URL).toString();
}

/** A per-request client that acts as the token's user. */
export function tokenClient(token: string): DbClient {
  const env = publicEnv();
  return createSupabaseClient<Database>(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    },
  );
}

export type ConnectorUser = { userId: string; clientId: string };

/**
 * Checks the bearer token's signature and expiry with Supabase. Only tokens
 * issued to an OAuth client (they carry `client_id`) are accepted, so a
 * Forkcast browser session token can't be replayed here.
 */
export async function verifyAccessToken(
  token: string | undefined,
): Promise<AuthInfo | undefined> {
  if (!token) return undefined;
  const { data, error } = await tokenClient(token).auth.getClaims(token);
  const claims = data?.claims;
  if (error || !claims?.sub) return undefined;
  const clientId = claims.client_id;
  if (typeof clientId !== "string" || !clientId) return undefined;
  if (claims.role !== "authenticated") return undefined;
  return {
    token,
    clientId,
    scopes: typeof claims.scope === "string" ? claims.scope.split(" ") : [],
    expiresAt: typeof claims.exp === "number" ? claims.exp : undefined,
    extra: { userId: claims.sub } satisfies Omit<ConnectorUser, "clientId">,
  };
}

/** The user behind a verified token (set by verifyAccessToken). */
export function connectorUser(
  auth: AuthInfo | undefined,
): ConnectorUser | null {
  const userId = auth?.extra?.userId;
  if (!auth || typeof userId !== "string") return null;
  return { userId, clientId: auth.clientId };
}
