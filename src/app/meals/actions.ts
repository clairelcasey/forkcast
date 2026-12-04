"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { MAX_PICTURE_BYTES } from "@/lib/meals/picture";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { isDemoUser } from "@/server/demo";
import {
  removeMealPicture,
  setMealPicture,
  type PictureResult,
} from "@/server/meal-pictures";

const idSchema = z.uuid();

export async function deleteMealLog(id: string) {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return;

  const user = await getCurrentUser();
  if (!user) return;

  // RLS already limits deletes to the user's own rows; the user_id filter
  // keeps that explicit.
  const supabase = await createClient();
  await supabase
    .from("meal_logs")
    .delete()
    .eq("id", parsed.data)
    .eq("user_id", user.id);

  refresh();
}

/**
 * Sets a saved meal's picture from an upload the phone already resized
 * (issue #31). The bytes are checked again here: size and real file type.
 */
export async function uploadMealPicture(
  savedMealId: string,
  formData: FormData,
): Promise<PictureResult> {
  const id = idSchema.safeParse(savedMealId);
  const file = formData.get("picture");
  if (!id.success || !(file instanceof Blob))
    return { ok: false, error: "Couldn't read that picture." };
  if (file.size > MAX_PICTURE_BYTES)
    return { ok: false, error: "That picture is too large. Try another." };

  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in again." };
  if (await isDemoUser(user.id))
    return { ok: false, error: "The demo account can't add pictures." };

  const bytes = new Uint8Array(await file.arrayBuffer());
  const result = await setMealPicture(user.id, id.data, bytes);
  if (result.ok) refresh();
  return result;
}

export async function deleteMealPicture(
  savedMealId: string,
): Promise<PictureResult> {
  const id = idSchema.safeParse(savedMealId);
  if (!id.success) return { ok: false, error: "Couldn't remove it." };
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in again." };
  const result = await removeMealPicture(user.id, id.data);
  if (result.ok) refresh();
  return result;
}
