import "server-only";
import { createClient } from "@/lib/supabase/server";
import { toProfile, type ProteinTargets } from "@/lib/targets/protein";

/**
 * Saves the user's protein targets, for the account page and the connector.
 * Runs as the user under RLS; no service role.
 */
export async function saveProteinTargets(
  userId: string,
  targets: ProteinTargets,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("profiles")
    .update(toProfile(targets))
    .eq("user_id", userId);
  if (error) throw new Error(`profiles update: ${error.code}`);
}
