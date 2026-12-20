import "server-only";
import { patternsText, type PatternOptions } from "@/lib/skin/patterns";
import {
  skinEntrySchema,
  skinText,
  type SkinEntryInput,
} from "@/lib/skin/skin";
import type { DbClient } from "@/lib/supabase/server";
import { addSkinLog, getSkinPatterns } from "@/server/skin";
import { resolveDay } from "./foods";
import { ToolError, type ToolAnswer } from "./run-tool";

/** A pimple, breakout or note, for today or a day up to 7 days back. */
export async function logSkinTool(
  db: DbClient,
  userId: string,
  input: SkinEntryInput & { day?: string },
): Promise<ToolAnswer> {
  const day = await resolveDay(db, userId, input.day);
  const parsed = skinEntrySchema.safeParse(input);
  if (!parsed.success)
    throw new ToolError(
      input.kind === "note"
        ? "A note entry needs the note text."
        : "Check the entry: count 1 to 50, areas from the list.",
      "bad_skin_entry",
    );
  const row = await addSkinLog(userId, parsed.data, day, "connector");
  return {
    data: {
      saved: {
        kind: "skin",
        id: row.id,
        date: row.local_date,
        entry: skinText(row),
      },
    },
    text: `Saved to the skin log for ${row.local_date}: ${skinText(row)}. (Log id ${row.id}; undo_log with kind "skin" removes it.)`,
  };
}

/** Foods more common in the days before flare-ups (plain code). */
export async function skinPatternsTool(
  db: DbClient,
  userId: string,
  options: PatternOptions,
): Promise<ToolAnswer> {
  const { today } = await resolveDay(db, userId);
  const patterns = await getSkinPatterns(userId, today, options);
  return { data: { ...patterns }, text: patternsText(patterns) };
}
