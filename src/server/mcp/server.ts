import "server-only";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { getToday } from "./get-today";
import { runTool } from "./run-tool";

/** Guidance claude.ai sees when it connects (rule 5: accuracy first). */
export const SERVER_INSTRUCTIONS = `Forkcast is the user's nutrition log. It stores meals and works out every number itself from USDA entries or the user's saved meals; never invent calories or protein. Before logging, ask as many questions as you need (portion, cooking method, brand). Targets come from plain code; Forkcast never shares workout or Strava details.`;

export function registerTools(server: McpServer) {
  server.registerTool(
    "get_today",
    {
      title: "Today's targets and meals",
      description:
        "The day's type, protein and calorie targets, what's been eaten, what's left, and the meals logged. Defaults to today in the user's time zone; `day` (YYYY-MM-DD) can be up to 7 days back.",
      inputSchema: z.object({
        day: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe("A past day, YYYY-MM-DD. Leave out for today."),
      }),
      annotations: {
        readOnlyHint: true,
        openWorldHint: false,
      },
    },
    ({ day }, ctx) =>
      runTool("get_today", ctx, (db, user) => getToday(db, user.userId, day)),
  );
}
