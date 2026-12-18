"use client";

import {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import { Check, ExternalLink } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  BATCH_FACTORS,
  batchLabel,
  type BatchFactor,
  type CookingLine,
} from "@/lib/recipes/cooking";
import {
  convertStep,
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

// ---------------------------------------------------------------------------
// Check-offs, remembered on this phone for a cooking session

const CHECKS_TTL_MS = 12 * 60 * 60 * 1000;
type Checks = { ingredients: number[]; steps: number[] };
const NO_CHECKS: Checks = { ingredients: [], steps: [] };
const checksKey = (recipeId: string) => `forkcast:cooking:${recipeId}`;

/** Raw stored checks; a string, so React can compare snapshots. */
function readRaw(recipeId: string): string | null {
  try {
    return window.localStorage.getItem(checksKey(recipeId));
  } catch {
    return null;
  }
}

function parseChecks(raw: string | null): Checks {
  if (!raw) return NO_CHECKS;
  try {
    const saved = JSON.parse(raw) as Checks & { at?: number };
    if (!saved.at || Date.now() - saved.at > CHECKS_TTL_MS) return NO_CHECKS;
    return {
      ingredients: Array.isArray(saved.ingredients) ? saved.ingredients : [],
      steps: Array.isArray(saved.steps) ? saved.steps : [],
    };
  } catch {
    return NO_CHECKS;
  }
}

const checkListeners = new Set<() => void>();

function subscribeChecks(onChange: () => void) {
  checkListeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    checkListeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

/**
 * Check-offs for one recipe, from this phone's storage. The server render
 * (and a phone without storage) starts with none.
 */
function useChecks(recipeId: string): [Checks, (next: Checks) => void] {
  const raw = useSyncExternalStore(
    subscribeChecks,
    () => readRaw(recipeId),
    () => null,
  );
  // Without storage (private mode), checks live in memory until reload.
  const [memory, setMemory] = useState<Checks | null>(null);
  const checks = useMemo(() => memory ?? parseChecks(raw), [memory, raw]);

  function update(next: Checks) {
    try {
      if (next.ingredients.length === 0 && next.steps.length === 0)
        window.localStorage.removeItem(checksKey(recipeId));
      else
        window.localStorage.setItem(
          checksKey(recipeId),
          JSON.stringify({ ...next, at: Date.now() }),
        );
      setMemory(null);
      checkListeners.forEach((l) => l());
    } catch {
      setMemory(next);
    }
  }
  return [checks, update];
}

const toggle = (list: number[], i: number) =>
  list.includes(i) ? list.filter((x) => x !== i) : [...list, i];

// ---------------------------------------------------------------------------
// Keep the screen on while the page is open (best effort; iOS 16.4+)

type WakeLockSentinelLike = { release: () => Promise<void> };

function useWakeLock(): boolean {
  const [active, setActive] = useState(false);
  useEffect(() => {
    const wakeLock = (
      navigator as Navigator & {
        wakeLock?: { request: (t: "screen") => Promise<WakeLockSentinelLike> };
      }
    ).wakeLock;
    if (!wakeLock) return;
    let lock: WakeLockSentinelLike | null = null;
    let stopped = false;
    async function request() {
      if (stopped || document.visibilityState !== "visible") return;
      try {
        const next = await wakeLock!.request("screen");
        if (stopped) {
          await next.release().catch(() => {});
          return;
        }
        lock = next;
        setActive(true);
      } catch {
        setActive(false);
      }
    }
    // The lock is dropped when the page is hidden; take it again on return.
    document.addEventListener("visibilitychange", request);
    void request();
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", request);
      void lock?.release().catch(() => {});
    };
  }, []);
  return active;
}

// ---------------------------------------------------------------------------

/**
 * The cooking view (issue #74): ingredients in the preferred units (e.g.
 * "190 g (1 ½ cups) flour") and the steps with amounts, temperatures and pan
 * sizes converted, all plain code (units.ts). Grams only come from the
 * line's USDA household measures. Tap a line or a step to check it off.
 */
export function CookingView({
  recipeId,
  lines,
  steps,
  sourceUrl,
  servings,
  wholeCalories,
  initialUnits,
  bareDegreesAreF,
}: {
  recipeId: string;
  lines: CookingLine[];
  steps: string[];
  sourceUrl: string | null;
  servings: number;
  wholeCalories: number;
  initialUnits: UnitPreference;
  bareDegreesAreF: boolean;
}) {
  const [units, setUnits] = useState<UnitPreference>(initialUnits);
  const [batch, setBatch] = useState<BatchFactor>(1);
  const [message, setMessage] = useState<string | null>(null);
  const [, startSaving] = useTransition();
  const [checks, updateChecks] = useChecks(recipeId);
  const screenOn = useWakeLock();

  function changeUnits(next: UnitPreference) {
    setUnits(next);
    setMessage(null);
    startSaving(async () => {
      const result = await setRecipeUnits(next);
      if (result.error) setMessage(result.error);
    });
  }

  const shownSteps = useMemo(() => {
    const ingredients = lines.map((l) => ({
      text: l.text,
      portions: l.portions,
    }));
    return steps.map((step) =>
      convertStep(step, {
        preference: units,
        bareDegreesAreF,
        factor: batch,
        ingredients,
      }),
    );
  }, [steps, lines, units, batch, bareDegreesAreF]);

  const anyChecked = checks.ingredients.length > 0 || checks.steps.length > 0;

  return (
    <>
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
            const done = checks.ingredients.includes(i);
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
              <li key={i}>
                <button
                  type="button"
                  aria-pressed={done}
                  onClick={() =>
                    updateChecks({
                      ...checks,
                      ingredients: toggle(checks.ingredients, i),
                    })
                  }
                  className="flex w-full items-start gap-3 px-4 py-3 text-left"
                >
                  <CheckMark done={done} />
                  <span
                    className={cn(
                      "flex min-w-0 flex-col gap-0.5",
                      done && "text-muted-foreground",
                    )}
                  >
                    <span className={cn(done && "line-through")}>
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
                    </span>
                    <span className="text-sm text-muted-foreground tabular-nums">
                      {details.join(" · ")}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {steps.length > 0 ? (
        <section aria-labelledby="steps" className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between gap-2">
            <h2 id="steps" className="font-medium">
              Steps
            </h2>
            {sourceUrl ? <OriginalLink href={sourceUrl} /> : null}
          </div>
          {screenOn ? (
            <p className="text-sm text-muted-foreground">
              The screen stays on while this page is open.
            </p>
          ) : null}
          <ol className="flex flex-col gap-2">
            {shownSteps.map((step, i) => {
              const done = checks.steps.includes(i);
              return (
                <li key={i}>
                  <button
                    type="button"
                    aria-pressed={done}
                    onClick={() =>
                      updateChecks({
                        ...checks,
                        steps: toggle(checks.steps, i),
                      })
                    }
                    className={cn(
                      "flex w-full items-start gap-3 rounded-xl border px-4 py-3 text-left",
                      done && "text-muted-foreground",
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "flex size-7 shrink-0 items-center justify-center rounded-full border text-sm font-medium tabular-nums",
                        done && "border-transparent bg-muted",
                      )}
                    >
                      {done ? <Check className="size-4" /> : i + 1}
                    </span>
                    <span className="pt-0.5 leading-relaxed">
                      <span className="sr-only">Step {i + 1}: </span>
                      {step}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      ) : sourceUrl ? (
        <p className="text-sm text-muted-foreground">
          No steps saved. <OriginalLink href={sourceUrl} />
        </p>
      ) : null}

      {anyChecked ? (
        <button
          type="button"
          onClick={() => updateChecks(NO_CHECKS)}
          className="h-11 self-start text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          Clear checks
        </button>
      ) : null}
    </>
  );
}

function CheckMark({ done }: { done: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border",
        done && "border-transparent bg-muted",
      )}
    >
      {done ? <Check className="size-3.5" /> : null}
    </span>
  );
}

function OriginalLink({ href }: { href: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-sm text-muted-foreground underline-offset-4 hover:underline"
    >
      View original
      <ExternalLink className="size-3.5" aria-hidden />
      <span className="sr-only">(opens the recipe)</span>
    </a>
  );
}
