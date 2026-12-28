"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  MAX_PROTEIN_TARGET_G,
  MIN_PROTEIN_TARGET_G,
  parseProteinTarget,
  parseProteinTargets,
  PROTEIN_DAYS,
  sameTargets,
  type ProteinTargets,
} from "@/lib/targets/protein";
import type { DayType } from "@/lib/targets/day-type";
import { setProteinTargets } from "./actions";

const asText = (t: ProteinTargets): Record<DayType, string> => ({
  rest: String(t.rest),
  strength: String(t.strength),
  run: String(t.run),
  long_run: String(t.long_run),
});

export function ProteinTargetForm({ targets }: { targets: ProteinTargets }) {
  const [values, setValues] = useState(asText(targets));
  const [saved, setSaved] = useState(targets);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const parsed = parseProteinTargets(values);
  const changed = parsed === null || !sameTargets(parsed, saved);
  const allSame = PROTEIN_DAYS.every(
    ({ type }) => values[type] === values.rest,
  );

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (parsed === null) {
      setMessage(
        `Pick targets from ${MIN_PROTEIN_TARGET_G} to ${MAX_PROTEIN_TARGET_G} g.`,
      );
      return;
    }
    if (!changed) return;
    startSaving(async () => {
      const result = await setProteinTargets(parsed);
      if (!result.error) {
        setSaved(parsed);
        setValues(asText(parsed));
      }
      setMessage(result.error ?? "Saved.");
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      {PROTEIN_DAYS.map(({ type, label }) => (
        <div key={type} className="flex items-center gap-2">
          <label htmlFor={`protein-${type}`} className="flex-1 text-sm">
            {label}
          </label>
          <Input
            id={`protein-${type}`}
            inputMode="numeric"
            value={values[type]}
            disabled={saving}
            onChange={(e) => {
              setValues({ ...values, [type]: e.target.value });
              setMessage(null);
            }}
            className="h-11 w-20 text-base tabular-nums"
          />
          <span className="text-sm text-muted-foreground">g</span>
        </div>
      ))}
      <div className="mt-1 flex items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          className="-ml-3 h-11 px-3"
          disabled={
            allSame || saving || parseProteinTarget(values.rest) === null
          }
          onClick={() => {
            const v = values.rest;
            setValues({ rest: v, strength: v, run: v, long_run: v });
            setMessage(null);
          }}
        >
          Use rest-day target every day
        </Button>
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
