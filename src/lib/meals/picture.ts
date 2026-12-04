// Pictures for saved meals (issue #31): plain code shared by the server
// actions, the connector and the pages.

/** Private Storage bucket for uploads (see the meal_pictures migration). */
export const PICTURE_BUCKET = "meal-pictures";
/** Uploads are resized on the phone; anything bigger is refused. */
export const MAX_PICTURE_BYTES = 512 * 1024;
/** Longest side the phone resizes to. */
export const PICTURE_SIZE = 512;

export type PictureType = "image/webp" | "image/jpeg";

/**
 * What the bytes really are, from their first bytes (the browser's stated
 * type isn't trusted). Null for anything but WebP and JPEG.
 */
export function sniffPictureType(bytes: Uint8Array): PictureType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return "image/jpeg";
  const ascii = (from: number, to: number) =>
    String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP")
    return "image/webp";
  return null;
}

/** Storage path for a new upload: the user's folder, a fresh name. */
export function picturePath(
  userId: string,
  fileId: string,
  type: PictureType,
): string {
  return `${userId}/${fileId}.${type === "image/webp" ? "webp" : "jpg"}`;
}

/**
 * A recipe page's picture link (the one Claude read on the page): https
 * only, no credentials, at most 1000 characters. Null otherwise.
 */
export function cleanImageUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  url.hash = "";
  const out = url.toString();
  return out.length <= 1000 ? out : null;
}

export type PictureSource =
  | { kind: "upload"; path: string }
  | { kind: "link"; url: string };

/** An upload wins over the recipe's own picture. */
export function pictureSource(meal: {
  photoPath: string | null;
  recipeImageUrl: string | null;
}): PictureSource | null {
  if (meal.photoPath) return { kind: "upload", path: meal.photoPath };
  if (meal.recipeImageUrl) return { kind: "link", url: meal.recipeImageUrl };
  return null;
}
