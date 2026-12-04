"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { fillOlderNutrients } from "./actions";

/** Fills in fiber on meals saved before it was stored (issue #78). */
export function FillOlderMeals() {
  const [message, setMessage] = useState<string | null>(null);
  const [running, startRunning] = useTransition();

  return (
    <div className="mt-6 flex flex-col gap-2 border-t pt-4">
      <p className="text-sm text-muted-foreground">
        Meals saved before fiber was tracked may have no fiber number. This
        looks their foods up again and fills it in. Calories and protein stay as
        they are.
      </p>
      <Button
        type="button"
        variant="outline"
        className="h-11 self-start"
        disabled={running}
        onClick={() =>
          startRunning(async () => {
            setMessage(null);
            const result = await fillOlderNutrients();
            setMessage(result.message);
          })
        }
      >
        {running ? "Filling in…" : "Fill in fiber for older meals"}
      </Button>
      {message ? (
        <p className="text-sm text-muted-foreground" role="status">
          {message}
        </p>
      ) : null}
    </div>
  );
}
