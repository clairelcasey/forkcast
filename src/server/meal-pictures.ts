import "server-only";
import { randomUUID } from "node:crypto";
import {
  MAX_PICTURE_BYTES,
  PICTURE_BUCKET,
  pictureSource,
  picturePath,
  sniffPictureType,
  type PictureSource,
} from "@/lib/meals/picture";
import { createClient } from "@/lib/supabase/server";

// Saved-meal pictures (issue #31). Uploads live in a private bucket and are
// shown through short-lived signed URLs; a recipe's own picture is a link.
// Everything runs as the user (Storage RLS: own folder only).

/** How long a signed picture URL works. A stale page just shows text. */
const SIGNED_URL_SECONDS = 60 * 60;

/** Image URLs for each source, in order (null where there's none). */
export async function pictureUrls(
  sources: (PictureSource | null)[],
): Promise<(string | null)[]> {
  const paths = [
    ...new Set(
      sources.flatMap((s) => (s?.kind === "upload" ? [s.path] : [])),
    ),
  ];
  const signed = new Map<string, string>();
  if (paths.length > 0) {
    const supabase = await createClient();
    const { data, error } = await supabase.storage
      .from(PICTURE_BUCKET)
      .createSignedUrls(paths, SIGNED_URL_SECONDS);
    if (error) console.error("picture urls failed", error.name);
    for (const row of data ?? [])
      if (row.path && row.signedUrl) signed.set(row.path, row.signedUrl);
  }
  return sources.map((s) =>
    !s ? null : s.kind === "link" ? s.url : (signed.get(s.path) ?? null),
  );
}

type PictureRow = {
  photo_path: string | null;
  recipes: { image_url: string | null } | null;
};

export const sourceOfRow = (row: PictureRow) =>
  pictureSource({
    photoPath: row.photo_path,
    recipeImageUrl: row.recipes?.image_url ?? null,
  });

/** Picture URL per saved meal id (any version), for meals that have one. */
export async function picturesForMeals(
  ids: string[],
): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("saved_meals")
    .select("id, photo_path, recipes(image_url)")
    .in("id", unique);
  if (error) {
    console.error("saved meal pictures failed", error.code);
    return new Map();
  }
  const rows = data ?? [];
  const urls = await pictureUrls(rows.map(sourceOfRow));
  const out = new Map<string, string>();
  rows.forEach((row, i) => {
    if (urls[i]) out.set(row.id, urls[i]);
  });
  return out;
}

export type PictureResult = { ok: true } | { ok: false; error: string };

/**
 * Stores an uploaded picture for one of the user's active saved meals. Older
 * versions that showed the previous upload move to the new one, and the old
 * file is removed.
 */
export async function setMealPicture(
  userId: string,
  savedMealId: string,
  bytes: Uint8Array,
): Promise<PictureResult> {
  if (bytes.length === 0 || bytes.length > MAX_PICTURE_BYTES)
    return { ok: false, error: "That picture is too large. Try another." };
  const type = sniffPictureType(bytes);
  if (!type) return { ok: false, error: "Use a JPEG or WebP picture." };

  const supabase = await createClient();
  const { data: meal } = await supabase
    .from("saved_meals")
    .select("id, photo_path")
    .eq("id", savedMealId)
    .eq("user_id", userId)
    .is("superseded_by", null)
    .eq("archived", false)
    .maybeSingle();
  if (!meal) return { ok: false, error: "That meal isn't there anymore." };

  const path = picturePath(userId, randomUUID(), type);
  const bucket = supabase.storage.from(PICTURE_BUCKET);
  const { error: uploadError } = await bucket.upload(path, bytes, {
    contentType: type,
    upsert: false,
  });
  if (uploadError) {
    console.error("picture upload failed", uploadError.name);
    return { ok: false, error: "Couldn't save the picture. Try again." };
  }

  const old = meal.photo_path;
  if (old) {
    await supabase
      .from("saved_meals")
      .update({ photo_path: path })
      .eq("user_id", userId)
      .eq("photo_path", old);
  }
  const { error } = await supabase
    .from("saved_meals")
    .update({ photo_path: path })
    .eq("id", meal.id)
    .eq("user_id", userId);
  if (error) {
    console.error("picture save failed", error.code);
    await bucket.remove([path]);
    return { ok: false, error: "Couldn't save the picture. Try again." };
  }
  if (old) await bucket.remove([old]);
  return { ok: true };
}

/** Removes a saved meal's uploaded picture (from every version using it). */
export async function removeMealPicture(
  userId: string,
  savedMealId: string,
): Promise<PictureResult> {
  const supabase = await createClient();
  const { data: meal } = await supabase
    .from("saved_meals")
    .select("photo_path")
    .eq("id", savedMealId)
    .eq("user_id", userId)
    .maybeSingle();
  const path = meal?.photo_path;
  if (!path) return { ok: true };
  const { error } = await supabase
    .from("saved_meals")
    .update({ photo_path: null })
    .eq("user_id", userId)
    .eq("photo_path", path);
  if (error) {
    console.error("picture remove failed", error.code);
    return { ok: false, error: "Couldn't remove the picture. Try again." };
  }
  await supabase.storage.from(PICTURE_BUCKET).remove([path]);
  return { ok: true };
}

/**
 * Deletes every uploaded picture in the user's folder (account deletion).
 * False if any are left.
 */
export async function removeAllPictures(userId: string): Promise<boolean> {
  const bucket = (await createClient()).storage.from(PICTURE_BUCKET);
  for (let round = 0; round < 20; round++) {
    const { data, error } = await bucket.list(userId, { limit: 100 });
    if (error) {
      console.error("picture list failed", error.name);
      return false;
    }
    if (!data || data.length === 0) return true;
    const { error: removeError } = await bucket.remove(
      data.map((f) => `${userId}/${f.name}`),
    );
    if (removeError) {
      console.error("picture cleanup failed", removeError.name);
      return false;
    }
  }
  return false;
}

export type SavedMealPicture = {
  id: string;
  name: string;
  nickname: string | null;
  calories: number;
  protein_g: number;
  recipeId: string | null;
  picture: string | null;
  hasUpload: boolean;
};

/** The user's active saved meals with their pictures, most recently used first. */
export async function savedMealsWithPictures(
  userId: string,
  limit = 100,
): Promise<SavedMealPicture[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("saved_meals")
    .select(
      "id, name, nickname, calories, protein_g, recipe_id, photo_path, recipes(image_url)",
    )
    .eq("user_id", userId)
    .is("superseded_by", null)
    .eq("archived", false)
    .order("last_used_at", { ascending: false, nullsFirst: false })
    .limit(limit);
  if (error) throw new Error(`saved meals: ${error.code}`);
  const rows = data ?? [];
  const urls = await pictureUrls(rows.map(sourceOfRow));
  return rows.map((r, i) => ({
    id: r.id,
    name: r.name,
    nickname: r.nickname,
    calories: Number(r.calories),
    protein_g: Number(r.protein_g),
    recipeId: r.recipe_id,
    picture: urls[i],
    hasUpload: r.photo_path !== null,
  }));
}
