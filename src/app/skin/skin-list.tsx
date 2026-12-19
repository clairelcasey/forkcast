"use client";

import { useState, useTransition } from "react";
import { X } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { dayLabel } from "@/lib/meals/days";
import { skinText, type SkinRow } from "@/lib/skin/skin";
import { removeSkinEntry } from "./actions";

export function SkinList({
  entries,
  today,
  days,
}: {
  entries: SkinRow[];
  today: string;
  days: number;
}) {
  const [pending, startRemoving] = useTransition();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const byDay = new Map<string, SkinRow[]>();
  for (const e of entries)
    byDay.set(e.local_date, [...(byDay.get(e.local_date) ?? []), e]);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Last {days} days</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">No entries yet.</p>
        ) : (
          [...byDay.entries()].map(([date, rows]) => (
            <section key={date} className="flex flex-col gap-1">
              <h2 className="text-sm font-medium">{dayLabel(date, today)}</h2>
              <ul className="flex flex-col">
                {rows.map((r) => (
                  <li
                    key={r.id}
                    className="flex min-h-11 items-center justify-between gap-2 text-sm"
                  >
                    <span className="break-words">
                      {skinText(r)}
                      {r.via === "connector" ? (
                        <span className="text-muted-foreground">
                          {" "}
                          · from Claude
                        </span>
                      ) : null}
                    </span>
                    {confirming === r.id ? (
                      <button
                        type="button"
                        disabled={pending}
                        className="h-11 shrink-0 rounded-md px-3 text-sm underline underline-offset-4"
                        onClick={() =>
                          startRemoving(async () => {
                            const res = await removeSkinEntry(r.id);
                            setError(res.error ?? null);
                            setConfirming(null);
                          })
                        }
                      >
                        {pending ? "Removing…" : "Remove"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Remove ${skinText(r)}`}
                        className="flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent"
                        onClick={() => setConfirming(r.id)}
                      >
                        <X className="size-4" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
        {error ? (
          <p role="status" className="text-sm text-muted-foreground">
            {error}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
