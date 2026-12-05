"use client";

import { useState, useTransition } from "react";
import { cn } from "@/lib/utils";
import {
  BATCH_FACTORS,
  batchLabel,
  type BatchFactor,
  type CookingLine,
} from "@/lib/recipes/cooking";
import {
  displayLine,
  formatKitchenNumber,
  type UnitPreference,
} from "@/lib/recipes/units";
import { setRecipeUnits } from "./actions";

const UNIT_CHOICES: { value: UnitPreference; label: string }[] = [
  { value: "metric", label: "Metric" },
  { value: "original", label: "As written" },
];

/** A row of toggle buttons; one is pressed. */
function Segmented<T extends string | number>({
  label,
  choices,
  value,
  onChange,
}: {
  label: string;
  choices: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex rounded-lg border p-0.5"
    >
      {choices.map((c) => (
        <button
          key={c.value}
          type="button"
          aria-pressed={c.value === value}
          onClick={() => onChange(c.value)}
          className={cn(
            "h-10 min-w-11 rounded-md px-3 text-sm",
            c.value === value
              ? "bg-primary font-medium text-primary-foreground"
              : "text-muted-foreground",
          )}
        >
          {c.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Ingredients in the preferred units, e.g. "190 g (1 ½ cups) flour", with a
 * batch size (issue #74). Conversions are plain code (units.ts); grams only
 * come from the line's USDA household measures.
 */
export function IngredientList({
  lines,
  servings,
  wholeCalories,
  initialUnits,
}: {
  lines: CookingLine[];
  servings: number;
  wholeCalories: number;
  initialUnits: UnitPreference;
}) {
  const [units, setUnits] = useState<UnitPreference>(initialUnits);
  const [batch, setBatch] = useState<BatchFactor>(1);
  const [message, setMessage] = useState<string | null>(null);
  const [, startSaving] = useTransition();

  function changeUnits(next: UnitPreference) {
    setUnits(next);
    setMessage(null);
    startSaving(async () => {
      const result = await setRecipeUnits(next);
      if (result.error) setMessage(result.error);
    });
  }

  return (
    <section aria-labelledby="ingredients" className="flex flex-col gap-3">
      <h2 id="ingredients" className="font-medium">
        Ingredients{" "}
        <span className="text-sm font-normal text-muted-foreground">
          ({batch === 1 ? "whole recipe" : `${batchLabel(batch)} batch`}:{" "}
          {Math.round(wholeCalories * batch)} kcal)
        </span>
      </h2>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented
          label="Units"
          choices={UNIT_CHOICES}
          value={units}
          onChange={changeUnits}
        />
        <Segmented
          label="Batch size"
          choices={BATCH_FACTORS.map((f) => ({
            value: f,
            label: batchLabel(f),
          }))}
          value={batch}
          onChange={setBatch}
        />
      </div>
      {batch !== 1 ? (
        <p className="text-sm text-muted-foreground">
          Makes {formatKitchenNumber(servings * batch)} servings. Each serving
          stays the same.
        </p>
      ) : null}
      {message ? (
        <p className="text-sm text-muted-foreground" role="status">
          {message}
        </p>
      ) : null}
      <ul className="divide-y rounded-xl border">
        {lines.map((l, i) => {
          const { amount, rest } = displayLine(l.text, {
            preference: units,
            factor: l.factor * batch,
            portions: l.portions,
          });
          const details =
            l.skipped !== null
              ? [`Not counted (${l.skipped})`]
              : [
                  `${Math.round((l.calories ?? 0) * batch)} kcal`,
                  `${Math.round((l.protein_g ?? 0) * batch * 10) / 10}g protein`,
                  ...(l.kept
                    ? [`${Math.round(l.kept * 100)}% ends up in the dish`]
                    : []),
                  ...(l.factor < 1 ? ["lighter version"] : []),
                ];
          return (
            <li key={i} className="flex flex-col gap-0.5 px-4 py-3">
              <p>
                {amount ? (
                  <>
                    <span className="font-medium tabular-nums">
                      {amount.primary}
                    </span>
                    {amount.secondary ? (
                      <span className="text-muted-foreground tabular-nums">
                        {" "}
                        ({amount.secondary})
                      </span>
                    ) : null}{" "}
                  </>
                ) : null}
                {rest}
              </p>
              <p className="text-sm text-muted-foreground tabular-nums">
                {details.join(" · ")}
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
