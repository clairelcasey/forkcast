import "server-only";
import type {
  AuthInfo,
  CallToolResult,
  ServerContext,
} from "@modelcontextprotocol/server";
import { dbProblem } from "@/lib/connector/db-error";
import { runWithClient } from "@/lib/supabase/scoped";
import type { DbClient } from "@/lib/supabase/server";
import { connectorUser, tokenClient, type ConnectorUser } from "./auth";

/** A tool's answer: JSON for the model plus a short text version. */
export type ToolAnswer = { data: Record<string, unknown>; text: string };

/** An error the user should see (shown in the chat as the tool's result). */
export class ToolError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

/** Throws a database error as itself (code only), never as "not found". */
export function throwIfDbError(error: { code?: string | null } | null): void {
  if (!error) return;
  const { message, code } = dbProblem(error);
  throw new ToolError(message, code);
}

/**
 * Runs one tool call as the token's user: refuses the demo account, logs the
 * call to connector_calls (rule 6: tool, ok/error code, latency; never the
 * input) and turns errors into a short message for the chat.
 */
export async function runTool(
  tool: string,
  ctx: ServerContext,
  fn: (db: DbClient, user: ConnectorUser) => Promise<ToolAnswer>,
): Promise<CallToolResult> {
  const auth: AuthInfo | undefined = ctx.http?.authInfo;
  const user = connectorUser(auth);
  if (!auth || !user)
    return failure(
      "Sign in to Forkcast again from Claude's connector settings.",
    );

  const db = tokenClient(auth.token);
  const started = performance.now();
  let errorCode: string | null = null;
  try {
    const { data: profile, error: profileError } = await db
      .from("profiles")
      .select("is_demo")
      .eq("user_id", user.userId)
      .maybeSingle();
    throwIfDbError(profileError);
    if (!profile)
      throw new ToolError("Forkcast couldn't find your profile.", "no_profile");
    if (profile.is_demo)
      throw new ToolError(
        "The demo account can't use the Claude connector.",
        "demo",
      );

    // Server helpers that call createClient() get this token's client too.
    const answer = await runWithClient(db, () => fn(db, user));
    return {
      content: [{ type: "text", text: answer.text }],
      structuredContent: answer.data,
    };
  } catch (err) {
    if (err instanceof ToolError) {
      errorCode = err.code;
      return failure(err.message);
    }
    errorCode = "internal";
    console.error(`mcp ${tool} failed`, err instanceof Error ? err.name : "");
    return failure("Something went wrong in Forkcast. Try again in a minute.");
  } finally {
    const { error } = await db.from("connector_calls").insert({
      user_id: user.userId,
      tool,
      client_id: user.clientId.slice(0, 200),
      ok: errorCode === null,
      error: errorCode,
      latency_ms: Math.round(performance.now() - started),
    });
    if (error) console.error("connector_calls insert failed", error.code);
  }
}

function failure(text: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text }] };
}
