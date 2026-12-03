"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import {
  factorLabel,
  lighterPhrase,
  type Contributor,
  type LighterOption,
} from "@/lib/recipes/levers";
import { saveLighterVersion } from "./actions";

const signed = (x: number, unit: string) =>
  `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x)}${unit}`;

/**
 * Biggest contributors and lighter options (issue #57). Neutral wording,
 * nothing in red (rule 7). Options are previews until saved.
 */
export function TrimSection({
  recipeId,
  contributors,
  options,
}: {
  recipeId: string;
  contributors: Contributor[];
  options: LighterOption[];
}) {
  const [picked, setPicked] = useState<LighterOption | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  function save() {
    if (!picked) return;
    const option = picked;
    startSaving(async () => {
      const result = await saveLighterVersion(
        recipeId,
        option.index,
        option.factor,
      );
      if (result.error) {
        setMessage(result.error);
      } else {
        setPicked(null);
        setMessage("Saved. Earlier logs keep their numbers.");
      }
    });
  }

  if (contributors.length === 0) return null;
  return (
    <section aria-labelledby="contributors" className="flex flex-col gap-2">
      <h2 id="contributors" className="font-medium">
        Biggest contributors{" "}
        <span className="text-sm font-normal text-muted-foreground">
          (per serving)
        </span>
      </h2>
      <ul className="divide-y rounded-xl border">
        {contributors.map((c) => {
          const mine = options.filter((o) => o.index === c.index);
          return (
            <li key={c.index} className="flex flex-col gap-2 px-4 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate">{c.name}</span>
                <span className="shrink-0 text-sm tabular-nums">
                  {c.calories} kcal · {c.share}%
                </span>
              </div>
              <span className="text-sm text-muted-foreground tabular-nums">
                {c.protein_g}g protein
              </span>
              {mine.length > 0 ? (
                <div
                  className="flex flex-wrap gap-2"
                  role="group"
                  aria-label={`Lighter options for ${c.name}`}
                >
                  {mine.map((o) => {
                    const active =
                      picked?.index === o.index && picked.factor === o.factor;
                    return (
                      <button
                        key={o.factor}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setPicked(active ? null : o);
                          setMessage(null);
                        }}
                        className={`flex h-11 items-center rounded-full border px-3 text-sm tabular-nums transition-colors ${active ? "border-foreground bg-foreground text-background" : "bg-background hover:bg-accent"}`}
                      >
                        {factorLabel(o.factor)}: {signed(o.calories, " kcal")}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {picked ? (
        <div
          className="flex flex-col gap-3 rounded-xl border bg-muted/40 p-4"
          aria-live="polite"
        >
          <p className="text-sm">
            Lighter option:{" "}
            {lighterPhrase(
              picked.factor,
              contributors.find((c) => c.index === picked.index)?.name ?? "",
            ).toLowerCase()}
            .
          </p>
          <p className="tabular-nums">
            <span className="text-lg font-semibold">
              {picked.serving.calories} kcal
            </span>{" "}
            · {picked.serving.protein_g}g protein a serving{" "}
            <span className="text-sm text-muted-foreground">
              ({signed(picked.calories, " kcal")},{" "}
              {signed(picked.protein_g, "g protein")})
            </span>
          </p>
          <Button className="h-11" onClick={save} disabled={saving}>
            {saving ? "Saving…" : "Save as the recipe"}
          </Button>
        </div>
      ) : null}
      {message ? (
        <p className="text-sm text-muted-foreground" role="status">
          {message}
        </p>
      ) : null}
    </section>
  );
}
