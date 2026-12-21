"use client";

import { useMemo, useState, useSyncExternalStore, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { dayLabel } from "@/lib/meals/days";
import { moveMealsToDays, setTimeZone } from "./actions";

export type MisdatedMealView = {
  id: string;
  name: string;
  from: string;
  to: string;
  time: string;
};

const noSubscribe = () => () => {};

/** The time zone that decides each log's day, and meals on the wrong day. */
export function TimeZoneCard({
  timeZone,
  follow,
  localTime,
  today,
  misdated,
}: {
  timeZone: string;
  follow: boolean;
  localTime: string;
  today: string;
  misdated: MisdatedMealView[];
}) {
  // The phone's time zone: only known in the browser (null while rendering
  // on the server, so hydration matches).
  const device = useSyncExternalStore(
    noSubscribe,
    () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    () => null,
  );
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const zones = useMemo(() => {
    const list = Intl.supportedValuesOf("timeZone");
    return list.includes(timeZone) ? list : [timeZone, ...list];
  }, [timeZone]);

  function save(tz: string, followPhone: boolean) {
    setMessage(null);
    start(async () => {
      const r = await setTimeZone({ timeZone: tz, followPhone });
      setMessage(r.error ?? "Saved.");
    });
  }

  function move() {
    setMessage(null);
    start(async () => {
      const r = await moveMealsToDays(
        misdated.map((m) => ({ id: m.id, day: m.to })),
      );
      setMessage(
        r.error ?? `Moved ${r.moved} meal${r.moved === 1 ? "" : "s"}.`,
      );
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Time zone</CardTitle>
        <p className="text-sm text-muted-foreground">
          Decides which day each meal, run and entry falls on. It&apos;s{" "}
          {localTime} there.
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <select
          aria-label="Time zone"
          className="h-11 rounded-md border bg-transparent px-3 text-base"
          value={timeZone}
          disabled={pending}
          onChange={(e) => save(e.target.value, false)}
        >
          {zones.map((z) => (
            <option key={z} value={z}>
              {z.replaceAll("_", " ")}
            </option>
          ))}
        </select>
        {follow ? (
          <p className="text-muted-foreground">Follows this phone.</p>
        ) : device ? (
          <Button
            type="button"
            variant="outline"
            size="lg"
            disabled={pending}
            onClick={() => save(device, true)}
          >
            Follow this phone ({device.replaceAll("_", " ")})
          </Button>
        ) : null}

        {misdated.length ? (
          <div className="flex flex-col gap-2 border-t pt-3">
            <p>
              {misdated.length === 1 ? "This meal falls" : "These meals fall"}{" "}
              on another day in this time zone:
            </p>
            <ul className="flex flex-col gap-1">
              {misdated.map((m) => (
                <li key={m.id}>
                  {m.name}{" "}
                  <span className="text-muted-foreground">
                    · {m.time}, {dayLabel(m.to, today)} (filed under{" "}
                    {dayLabel(m.from, today)})
                  </span>
                </li>
              ))}
            </ul>
            <Button type="button" size="lg" disabled={pending} onClick={move}>
              Move {misdated.length === 1 ? "it" : "them"} to the right day
            </Button>
          </div>
        ) : null}
        {message ? (
          <p role="status" className="text-muted-foreground">
            {message}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
