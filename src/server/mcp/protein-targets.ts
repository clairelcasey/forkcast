import "server-only";
import type { DbClient } from "@/lib/supabase/server";
import {
  changeTargets,
  fromProfile,
  proteinTargetsText,
  sameTargets,
  type ProteinTargets,
} from "@/lib/targets/protein";
import { saveProteinTargets } from "@/server/protein-targets";
import { throwIfDbError, ToolError, type ToolAnswer } from "./run-tool";

/** Changes the daily protein targets; day types not given keep theirs. */
export async function setProteinTargetTool(
  db: DbClient,
  userId: string,
  input: Partial<ProteinTargets> & { every_day?: number },
): Promise<ToolAnswer> {
  if (Object.values(input).every((v) => v === undefined))
    throw new ToolError(
      "Give a target: every_day, or one or more day types.",
      "no_target",
    );
  const { data, error } = await db
    .from("profiles")
    .select(
      "protein_rest_g, protein_strength_g, protein_run_g, protein_long_run_g",
    )
    .eq("user_id", userId)
    .maybeSingle();
  throwIfDbError(error);
  if (!data)
    throw new ToolError("Forkcast couldn't find your profile.", "no_profile");

  const previous = fromProfile(data);
  const targets = changeTargets(previous, input);
  const changed = !sameTargets(previous, targets);
  if (changed) await saveProteinTargets(userId, targets);
  return {
    data: { protein_targets_g: targets, previous_g: previous },
    text: changed
      ? `Protein target set to ${proteinTargetsText(targets)} (was ${proteinTargetsText(previous)}).`
      : `Protein target stays ${proteinTargetsText(targets)}.`,
  };
}
