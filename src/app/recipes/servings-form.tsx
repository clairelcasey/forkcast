"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { changeServings } from "./actions";

export function ServingsForm({
  id,
  servings,
}: {
  id: string;
  servings: number;
}) {
  const [value, setValue] = useState(String(servings));
  const [message, setMessage] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const n = Number(value.replace(",", "."));
  const changed = Number.isFinite(n) && n > 0 && n !== servings;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!changed) return;
    startSaving(async () => {
      const result = await changeServings(id, n);
      setMessage(result.error ?? "Saved. Earlier logs keep their numbers.");
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <label htmlFor="servings" className="text-sm font-medium">
        Servings
      </label>
      <div className="flex gap-2">
        <Input
          id="servings"
          inputMode="decimal"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setMessage(null);
          }}
          className="h-11 w-24 text-base tabular-nums"
        />
        <Button
          type="submit"
          variant="outline"
          className="h-11"
          disabled={!changed || saving}
        >
          {saving ? "Saving…" : "Change"}
        </Button>
      </div>
      {message ? (
        <p className="text-sm text-muted-foreground" role="status">
          {message}
        </p>
      ) : null}
    </form>
  );
}
