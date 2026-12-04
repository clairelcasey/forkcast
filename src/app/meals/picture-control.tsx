"use client";

import { useId, useRef, useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { resizePicture } from "@/lib/meals/resize-picture";
import { cn } from "@/lib/utils";
import { deleteMealPicture, uploadMealPicture } from "./actions";

/**
 * Add, change or remove a saved meal's picture (issue #31). The phone
 * resizes it first; iOS offers the camera, photo library or files.
 */
export function PictureControl({
  savedMealId,
  mealName,
  hasPicture,
  hasUpload,
}: {
  savedMealId: string;
  mealName: string;
  /** Any picture, including a recipe page's. */
  hasPicture: boolean;
  /** An uploaded picture (only those can be removed here). */
  hasUpload: boolean;
}) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function upload(file: File) {
    setError(null);
    startTransition(async () => {
      let blob: Blob;
      try {
        blob = await resizePicture(file);
      } catch {
        setError("Couldn't read that picture. Try another.");
        return;
      }
      const form = new FormData();
      form.set("picture", blob);
      const result = await uploadMealPicture(savedMealId, form);
      if (!result.ok) setError(result.error);
    });
  }

  function remove() {
    setError(null);
    startTransition(async () => {
      const result = await deleteMealPicture(savedMealId);
      if (!result.ok) setError(result.error);
    });
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-1">
        <input
          ref={input}
          id={inputId}
          type="file"
          accept="image/*"
          className="sr-only"
          disabled={pending}
          aria-label={`${hasPicture ? "Change" : "Add"} picture for ${mealName}`}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) upload(file);
          }}
        />
        <label
          htmlFor={inputId}
          aria-hidden
          className={cn(
            buttonVariants({ variant: "outline", size: "sm" }),
            "h-11 cursor-pointer",
            pending && "pointer-events-none opacity-50",
          )}
        >
          {pending ? <Loader2 className="size-4 animate-spin" /> : null}
          {hasPicture ? "Change picture" : "Add picture"}
        </label>
        {hasUpload ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-11 text-muted-foreground"
            disabled={pending}
            onClick={remove}
            aria-label={`Remove picture for ${mealName}`}
          >
            Remove
          </Button>
        ) : null}
      </div>
      {error ? (
        <p role="status" className="text-sm text-muted-foreground">
          {error}
        </p>
      ) : null}
    </div>
  );
}
