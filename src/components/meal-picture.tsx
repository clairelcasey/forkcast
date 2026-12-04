"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

const SIZES = {
  sm: "size-7 rounded-full",
  md: "size-10 rounded-md",
  lg: "size-16 rounded-lg",
  hero: "aspect-[4/3] w-full rounded-xl",
} as const;

/**
 * A saved meal's picture (issue #31): an upload (signed URL) or a recipe
 * page's picture (a link to the site). Decorative, since the meal's name is
 * always next to it. A broken or expired link hides it, leaving the text.
 */
export function MealPicture({
  src,
  size,
  className,
}: {
  src: string;
  size: keyof typeof SIZES;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    // Not next/image: sources are signed Storage URLs and recipe sites.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      // Recipe sites don't learn which page shows their picture.
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={cn("shrink-0 bg-muted object-cover", SIZES[size], className)}
    />
  );
}
