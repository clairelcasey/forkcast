import {
  getPublicOrigin,
  metadataCorsOptionsRequestHandler,
  protectedResourceHandler,
} from "mcp-handler";
import { authServerUrl } from "@/server/mcp/auth";

// RFC 9728 metadata for /api/mcp: tells claude.ai to sign in with the
// Supabase OAuth server. Served both at the root and at the path-suffixed URL
// (/.well-known/oauth-protected-resource/api/mcp) that newer clients try first.
export function GET(req: Request) {
  // The public origin (Vercel's forwarded host), not the internal req.url.
  const resource = new URL("/api/mcp", getPublicOrigin(req));
  return protectedResourceHandler({
    authServerUrls: [authServerUrl()],
    resourceUrl: resource.toString(),
  })(req);
}

export const OPTIONS = metadataCorsOptionsRequestHandler();
