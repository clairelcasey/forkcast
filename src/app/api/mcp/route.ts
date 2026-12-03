import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { registerTools, SERVER_INSTRUCTIONS } from "@/server/mcp/server";
import { verifyAccessToken } from "@/server/mcp/auth";

// The claude.ai custom connector (issue #55): MCP over stateless Streamable
// HTTP. Requests without a valid Supabase OAuth token get a 401 that points
// at /.well-known/oauth-protected-resource, which names the auth server.
const handler = createMcpHandler(registerTools, {
  serverInfo: { name: "Forkcast", version: "1.0.0" },
  instructions: SERVER_INSTRUCTIONS,
});

const authed = withMcpAuth(handler, (_req, token) => verifyAccessToken(token), {
  required: true,
  resourceMetadataPath: "/.well-known/oauth-protected-resource/api/mcp",
});

export { authed as GET, authed as POST, authed as DELETE };
