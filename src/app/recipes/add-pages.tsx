"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { addRecipePages } from "./actions";

/** Offered only while home-cooked saved meals have no recipe page. */
export function AddRecipePages({ names }: { names: string[] }) {
  const [error, setError] = useState<string | null>(null);
  const [saving, start] = useTransition();
  const n = names.length;
  return (
    <section className="flex flex-col gap-3 rounded-xl border p-4">
      <div className="flex flex-col gap-1">
        <p className="font-medium">
          {n === 1
            ? "1 home-cooked meal has no recipe page"
            : `${n} home-cooked meals have no recipe page`}
        </p>
        <p className="text-sm text-muted-foreground">{names.join(", ")}</p>
      </div>
      <Button
        type="button"
        variant="outline"
        disabled={saving}
        onClick={() =>
          start(async () => {
            const result = await addRecipePages();
            setError(result.error ?? null);
          })
        }
      >
        {saving ? "Adding…" : n === 1 ? "Add its page" : "Add their pages"}
      </Button>
      {error ? <p className="text-sm text-muted-foreground">{error}</p> : null}
    </section>
  );
}
