// Sign-in can interrupt the claude.ai connector's consent page. Only that page
// is carried through /login (never an arbitrary `next`, which would be an
// open redirect).

export const CONSENT_PATH = "/oauth/consent";

/** Supabase authorization ids are short tokens; nothing else is accepted. */
const AUTHORIZATION_ID = /^[A-Za-z0-9_-]{1,128}$/;

export function readAuthorizationId(value: unknown): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  return typeof raw === "string" && AUTHORIZATION_ID.test(raw) ? raw : null;
}

export function consentPath(authorizationId: string): string {
  return `${CONSENT_PATH}?authorization_id=${encodeURIComponent(authorizationId)}`;
}

/** The consent page to return to after sign-in, or null for anything else. */
export function safeConsentReturn(next: unknown): string | null {
  if (typeof next !== "string" || !next.startsWith(`${CONSENT_PATH}?`))
    return null;
  let url: URL;
  try {
    url = new URL(next, "https://forkcast.invalid");
  } catch {
    return null;
  }
  if (
    url.origin !== "https://forkcast.invalid" ||
    url.pathname !== CONSENT_PATH
  )
    return null;
  const id = readAuthorizationId(url.searchParams.get("authorization_id"));
  return id ? consentPath(id) : null;
}
