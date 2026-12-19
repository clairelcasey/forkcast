"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  addDays,
  dayLabel,
  isLoggableDate,
  MAX_DAYS_BACK,
} from "@/lib/meals/days";
import {
  KIND_LABELS,
  MAX_SKIN_COUNT,
  MAX_SKIN_NOTE,
  SKIN_AREAS,
  SKIN_KINDS,
  type SkinArea,
  type SkinKind,
} from "@/lib/skin/skin";
import { cn } from "@/lib/utils";
import { addSkinEntry } from "./actions";

const chip =
  "h-11 rounded-full border px-4 text-sm transition-colors aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground";

export function SkinForm({ today }: { today: string }) {
  const [kind, setKind] = useState<SkinKind>("pimple");
  const [count, setCount] = useState("");
  const [areas, setAreas] = useState<SkinArea[]>([]);
  const [showNote, setShowNote] = useState(false);
  const [note, setNote] = useState("");
  const [date, setDate] = useState(today);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  const isNote = kind === "note";
  const noteOpen = isNote || showNote;
  const canSave = !saving && (!isNote || note.trim().length > 0);

  function toggleArea(a: SkinArea) {
    setAreas((cur) =>
      cur.includes(a) ? cur.filter((x) => x !== a) : [...cur, a],
    );
    setMessage(null);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(count);
    startSaving(async () => {
      const result = await addSkinEntry({
        kind,
        count:
          kind === "pimple" && count && Number.isInteger(n) ? n : undefined,
        areas: isNote ? [] : areas,
        note: noteOpen && note.trim() ? note.trim() : undefined,
        date,
      });
      if (result.error) {
        setMessage(result.error);
      } else {
        setCount("");
        setAreas([]);
        setNote("");
        setShowNote(false);
        setMessage("Saved.");
      }
    });
  }

  const days = Array.from({ length: 3 }, (_, i) => addDays(today, -i));
  const earlier = !days.includes(date);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Add an entry</CardTitle>
        <p className="text-sm text-muted-foreground">
          Log flare-ups to see which foods tend to come before them.
        </p>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <fieldset className="flex flex-wrap gap-2">
            <legend className="sr-only">What</legend>
            {SKIN_KINDS.map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kind === k}
                className={chip}
                onClick={() => {
                  setKind(k);
                  setMessage(null);
                }}
              >
                {KIND_LABELS[k]}
              </button>
            ))}
          </fieldset>

          {kind === "pimple" ? (
            <label className="flex items-center gap-3 text-sm">
              <span className="text-muted-foreground">How many</span>
              <Input
                className="h-11 w-24"
                inputMode="numeric"
                placeholder="1"
                value={count}
                onChange={(e) =>
                  setCount(e.target.value.replace(/\D/g, "").slice(0, 2))
                }
                aria-label="How many pimples"
                max={MAX_SKIN_COUNT}
              />
            </label>
          ) : null}

          {!isNote ? (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm text-muted-foreground">
                Where (optional)
              </legend>
              <div className="flex flex-wrap gap-2">
                {SKIN_AREAS.map((a) => (
                  <button
                    key={a}
                    type="button"
                    aria-pressed={areas.includes(a)}
                    className={cn(chip, "h-9 px-3 capitalize")}
                    onClick={() => toggleArea(a)}
                  >
                    {a}
                  </button>
                ))}
              </div>
            </fieldset>
          ) : null}

          {noteOpen ? (
            <label className="flex flex-col gap-2 text-sm">
              <span className="text-muted-foreground">
                {isNote ? "Note" : "Other notes"}
              </span>
              <textarea
                className="min-h-20 rounded-md border bg-transparent px-3 py-2 text-base shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                maxLength={MAX_SKIN_NOTE}
                placeholder={
                  isNote
                    ? "Stress, sleep, new skincare, cycle…"
                    : "Anything else worth noting"
                }
                value={note}
                onChange={(e) => {
                  setNote(e.target.value);
                  setMessage(null);
                }}
              />
            </label>
          ) : (
            <button
              type="button"
              className="self-start text-sm text-muted-foreground underline underline-offset-4"
              onClick={() => setShowNote(true)}
            >
              Add other notes
            </button>
          )}

          <fieldset className="flex flex-wrap items-center gap-2">
            <legend className="mb-2 text-sm text-muted-foreground">Day</legend>
            {days.map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={date === d}
                className={cn(chip, "h-9 px-3")}
                onClick={() => setDate(d)}
              >
                {dayLabel(d, today)}
              </button>
            ))}
            <Input
              type="date"
              aria-label="Earlier day"
              className={cn("h-9 w-auto", earlier && "border-primary")}
              min={addDays(today, -MAX_DAYS_BACK)}
              max={today}
              value={date}
              onChange={(e) => {
                if (isLoggableDate(e.target.value, today))
                  setDate(e.target.value);
              }}
            />
          </fieldset>

          <Button type="submit" size="lg" disabled={!canSave}>
            {saving ? "Saving…" : "Save"}
          </Button>
          {message ? (
            <p role="status" className="text-sm text-muted-foreground">
              {message}
            </p>
          ) : null}
        </form>
      </CardContent>
    </Card>
  );
}
