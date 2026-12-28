"use server";

import { redirect } from "next/navigation";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { isDemoUser } from "@/server/demo";
import { disconnectStrava } from "@/server/strava";
import { removeAllPictures } from "@/server/meal-pictures";
import { refresh } from "next/cache";
import { summaryText } from "@/lib/meals/backfill";
import { backfillNutrients } from "@/server/backfill";
import {
  MAX_FIBER_TARGET_G,
  MIN_FIBER_TARGET_G,
  parseFiberTarget,
} from "@/lib/meals/fiber";
import {
  MAX_PROTEIN_TARGET_G,
  MIN_PROTEIN_TARGET_G,
  parseProteinTargets,
  type ProteinTargets,
} from "@/lib/targets/protein";
import { saveProteinTargets } from "@/server/protein-targets";

/**
 * Fills in fiber (and the other #46 nutrients) on meals looked up before
 * they were stored (issue #78). Plain code over USDA; runs as the user.
 */
export async function fillOlderNutrients(): Promise<{
  message: string;
  error?: boolean;
}> {
  const user = await getCurrentUser();
  if (!user) return { message: "Sign in again to continue.", error: true };
  if (await isDemoUser(user.id)) {
    return { message: "The demo account's meals already have fiber numbers." };
  }
  try {
    const summary = await backfillNutrients(user.id);
    refresh();
    return { message: summaryText(summary) };
  } catch (err) {
    console.error("nutrient backfill failed", (err as Error).name);
    return {
      message: "Couldn't reach the nutrition database. Try again later.",
      error: true,
    };
  }
}

/** Sets the daily fiber goal (issue #38). Runs as the user under RLS. */
export async function setFiberTarget(
  value: number,
): Promise<{ error?: string }> {
  const grams = parseFiberTarget(value);
  if (grams === null) {
    return {
      error: `Pick a goal from ${MIN_FIBER_TARGET_G} to ${MAX_FIBER_TARGET_G} g.`,
    };
  }
  const user = await getCurrentUser();
  if (!user) return { error: "Sign in again to save." };
  const supabase = await createClient();
  const { error } = await supabase
    .from("profiles")
    .update({ fiber_target_g: grams })
    .eq("user_id", user.id);
  if (error) return { error: "Couldn't save. Try again." };
  refresh();
  return {};
}

/** Sets the protein target for each day type. Runs as the user under RLS. */
export async function setProteinTargets(
  values: ProteinTargets,
): Promise<{ error?: string }> {
  const targets = parseProteinTargets(values);
  if (targets === null) {
    return {
      error: `Pick targets from ${MIN_PROTEIN_TARGET_G} to ${MAX_PROTEIN_TARGET_G} g.`,
    };
  }
  const user = await getCurrentUser();
  if (!user) return { error: "Sign in again to save." };
  try {
    await saveProteinTargets(user.id, targets);
  } catch {
    return { error: "Couldn't save. Try again." };
  }
  refresh();
  return {};
}

export type DeleteState = { error?: string };

// What the user types to confirm. ("use server" files export only async
// functions, so the form keeps its own copy.)
const DELETE_CONFIRMATION = "delete";

/**
 * Deletes the signed-in user's account and all their data: revokes Strava
 * access, then removes the auth user, which cascades to every table. Runs as
 * the user (delete_my_account only ever deletes auth.uid()); no service role.
 */
export async function deleteAccount(
  _prev: DeleteState,
  formData: FormData,
): Promise<DeleteState> {
  const confirmation = String(formData.get("confirm") ?? "")
    .trim()
    .toLowerCase();
  if (confirmation !== DELETE_CONFIRMATION) {
    return { error: `Type "${DELETE_CONFIRMATION}" to confirm.` };
  }

  const user = await getCurrentUser();
  if (!user) return { error: "Sign in again to delete your account." };
  if (await isDemoUser(user.id)) {
    return { error: "The demo account can't be deleted." };
  }

  // Uploaded meal pictures aren't rows, so they don't cascade: remove them
  // first, and stop if any are left (issue #31).
  if (!(await removeAllPictures(user.id))) {
    return { error: "Couldn't delete your meal pictures. Try again." };
  }

  // Revoke on Strava's side too (best effort; removes our copy either way).
  await disconnectStrava(user.id);

  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_my_account");
  if (error) {
    console.error("delete_my_account failed", error.code);
    return { error: "Couldn't delete the account. Try again." };
  }

  // The session's user is gone; clear the cookies.
  await supabase.auth.signOut().catch(() => {});
  redirect("/login?deleted=1");
}
