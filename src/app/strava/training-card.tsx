"use client";

import { useEffect, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatRunDistance, type DistanceUnit } from "@/lib/targets/manual-run";
import {
  disconnectStravaAction,
  logPilatesToday,
  logRunToday,
  removeManualRun,
  removePilatesToday,
  syncStravaNow,
} from "./actions";

const STALE_MS = 60 * 60 * 1000;

const NOTES: Record<string, string> = {
  connected: "Strava connected.",
  declined: "Strava wasn't connected.",
  "needs-activity-access": "Allow activity access on Strava to see your runs.",
  failed: "Couldn't connect Strava. Try again.",
  unavailable: "Strava isn't set up for this app yet.",
};

export function TrainingCard({
  stravaAvailable,
  connected,
  lastSyncedAt,
  pilatesToday,
  runsToday,
  distanceUnit,
  date,
  isToday,
  result,
}: {
  stravaAvailable: boolean;
  connected: boolean;
  lastSyncedAt: string | null;
  pilatesToday: boolean;
  /** Runs entered by hand today. */
  runsToday: { id: string; distance_m: number }[];
  distanceUnit: DistanceUnit;
  /** The day shown (YYYY-MM-DD); the buttons add to it. */
  date: string;
  isToday: boolean;
  /** ?strava=… after the Strava redirect. */
  result: string | null;
}) {
  const [note, setNote] = useState<string | null>(
    result ? (NOTES[result] ?? null) : null,
  );
  const [reconnect, setReconnect] = useState(false);
  const [pending, startTransition] = useTransition();
  const [runOpen, setRunOpen] = useState(false);
  const [distance, setDistance] = useState("");
  const [runError, setRunError] = useState<string | null>(null);
  const unitLabel = distanceUnit === "mi" ? "Miles" : "Kilometers";

  function saveRun(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const result = await logRunToday(distance, date);
      if (result.error) {
        setRunError(result.error);
      } else {
        setRunError(null);
        setDistance("");
        setRunOpen(false);
      }
    });
  }

  // The note after the Strava redirect shows once; tidy the URL.
  useEffect(() => {
    if (result) window.history.replaceState(null, "", window.location.pathname);
  }, [result]);

  // Sync in the background when the last sync is over an hour old.
  useEffect(() => {
    if (!connected || !navigator.onLine) return;
    const last = lastSyncedAt ? new Date(lastSyncedAt).getTime() : 0;
    if (Date.now() - last < STALE_MS) return;
    startTransition(async () => {
      const result = await syncStravaNow();
      if (!result.ok && result.reconnect) setReconnect(true);
    });
  }, [connected, lastSyncedAt]);

  function sync() {
    startTransition(async () => {
      const result = await syncStravaNow();
      setReconnect(!result.ok && result.reconnect);
      setNote(result.ok ? "Synced." : result.error);
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Training</CardTitle>
        {stravaAvailable ? (
          <p className="text-sm text-muted-foreground">
            {connected && !reconnect
              ? `Strava connected${lastSyncedAt ? ` · synced ${ago(lastSyncedAt)}` : ""}`
              : connected
                ? "Reconnect Strava to keep syncing. Day types use manual entries until then."
                : "Connect Strava to set day types from your runs."}
          </p>
        ) : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {stravaAvailable && (!connected || reconnect) ? (
          <Button asChild size="lg">
            <a href="/api/strava/connect">
              {connected ? "Reconnect Strava" : "Connect Strava"}
            </a>
          </Button>
        ) : null}
        {connected && !reconnect ? (
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={sync}
          >
            {pending ? "Syncing…" : "Sync now"}
          </Button>
        ) : null}

        {runsToday.map((run) => (
          <p key={run.id} className="flex items-center justify-between text-sm">
            <span>Run · {formatRunDistance(run.distance_m, distanceUnit)}</span>
            <Button
              type="button"
              variant="link"
              className="h-auto p-0"
              disabled={pending}
              onClick={() => startTransition(() => removeManualRun(run.id))}
            >
              Remove
            </Button>
          </p>
        ))}
        {runOpen ? (
          <form onSubmit={saveRun} className="flex flex-col gap-2">
            <div className="flex gap-2">
              <Input
                autoFocus
                inputMode="decimal"
                enterKeyHint="done"
                aria-label={unitLabel}
                placeholder={unitLabel}
                value={distance}
                onChange={(e) => setDistance(e.target.value)}
                className="h-11 flex-1"
              />
              <Button
                type="submit"
                size="lg"
                disabled={pending || !distance.trim()}
              >
                Save
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="lg"
                onClick={() => {
                  setRunOpen(false);
                  setRunError(null);
                }}
              >
                Cancel
              </Button>
            </div>
            {runError ? (
              <p role="alert" className="text-sm text-muted-foreground">
                {runError}
              </p>
            ) : null}
          </form>
        ) : (
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => setRunOpen(true)}
          >
            {runsToday.length ? "I ran again" : "I ran"}
          </Button>
        )}

        {pilatesToday ? (
          <p className="flex items-center justify-between text-sm">
            <span>{isToday ? "Pilates logged today." : "Pilates logged."}</span>
            <Button
              type="button"
              variant="link"
              className="h-auto p-0"
              disabled={pending}
              onClick={() => startTransition(() => removePilatesToday(date))}
            >
              Remove
            </Button>
          </p>
        ) : (
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => startTransition(() => logPilatesToday(date))}
          >
            I did Pilates
          </Button>
        )}

        {note ? (
          <p role="status" className="text-sm text-muted-foreground">
            {note}
          </p>
        ) : null}

        {connected ? (
          <Button
            type="button"
            variant="link"
            className="h-auto self-start p-0 text-muted-foreground"
            disabled={pending}
            onClick={() => {
              if (window.confirm("Disconnect Strava? Synced workouts stay.")) {
                startTransition(() => disconnectStravaAction());
              }
            }}
          >
            Disconnect Strava
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}

function ago(iso: string) {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}
