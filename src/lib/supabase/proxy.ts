import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { publicEnv } from "@/lib/env";
import { CONSENT_PATH, safeConsentReturn } from "@/lib/connector/consent-path";
import type { Database } from "./database.types";

// /api/mcp and /.well-known use a bearer token (the claude.ai connector), not
// the cookie session, and answer 401 themselves.
const PUBLIC_PATHS = [
  "/login",
  "/api/health",
  "/api/mcp",
  "/.well-known",
  "/manifest.webmanifest",
];

// Refreshes the Supabase session cookie on every request and sends
// signed-out visitors to /login.
export async function updateSession(request: NextRequest) {
  const env = publicEnv();
  let response = NextResponse.next({ request });

  const supabase = createServerClient<Database>(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
          Object.entries(headers).forEach(([key, value]) =>
            response.headers.set(key, value),
          );
        },
      },
    },
  );

  // Don't run code between createServerClient and getClaims: it can make
  // session refresh flaky.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims);
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PATHS.some(
    (p) => path === p || path.startsWith(`${p}/`),
  );

  if (!signedIn && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    // Keep a "Log in Forkcast" line through sign-in.
    const log = request.nextUrl.searchParams.get("log");
    if (path === "/" && log) url.searchParams.set("log", log);
    // And the claude.ai connector's consent page.
    if (path === CONSENT_PATH) {
      const next = safeConsentReturn(path + request.nextUrl.search);
      if (next) url.searchParams.set("next", next);
    }
    return NextResponse.redirect(url);
  }

  if (signedIn && path === "/login") {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return response;
}
