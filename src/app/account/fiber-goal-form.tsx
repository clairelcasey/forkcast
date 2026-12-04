"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { parseFiberTarget } from "@/lib/meals/fiber";
import { setFiberTarget } from "./actions";

export function FiberGoalForm({ target }: { target: number }) {
  const [value, setValue] = useState(String(target));
  const [saved, setSaved] = useState(target);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const grams = parseFiberTarget(value);
  const changed = grams !== null && grams !== saved;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (grams === null) {
      setMessage("Pick a goal from 5 to 100 g.");
      return;
    }
    if (!changed) return;
    startSaving(async () => {
      const result = await setFiberTarget(grams);
      if (!result.error) setSaved(grams);
      setMessage(result.error ?? "Saved.");
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <label htmlFor="fiber-goal" className="sr-only">
        Fiber goal in grams
      </label>
      <div className="flex items-center gap-2">
        <Input
          id="fiber-goal"
          inputMode="numeric"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setMessage(null);
          }}
          className="h-11 w-20 text-base tabular-nums"
        />
        <span className="text-sm text-muted-foreground">g a day</span>
        <Button
          type="submit"
          variant="outline"
          className="ml-auto h-11"
          disabled={!changed || saving}
        >
          {saving ? "Saving…" : "Save"}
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
