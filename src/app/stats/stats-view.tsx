import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { redirect } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { HEAVY_EDIT_CHANGE } from "@/lib/meals/edits";
import type { Latency, Share } from "@/lib/stats/stats";
import type { NutrientAverages } from "@/lib/stats/nutrients";
import { NUTRIENT_LABELS } from "@/lib/meals/nutrients";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { STATS_RANGES, statsFor, type StatsRange } from "@/server/stats";

const RANGE_LABELS: Record<StatsRange, string> = {
  "7d": "7 days",
  "30d": "30 days",
  all: "All time",
};

const isRange = (r: unknown): r is StatsRange =>
  typeof r === "string" && Object.hasOwn(STATS_RANGES, r);

// Reads cookies, so render it inside <Suspense>.
export async function StatsView({
  searchParams,
}: {
  searchParams: Promise<{ range?: string | string[] }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { range: rawRange } = await searchParams;
  const range: StatsRange = isRange(rawRange) ? rawRange : "30d";

  const supabase = await createClient();
  const [stats, { data: profile }] = await Promise.all([
    statsFor(user.id, range),
    supabase
      .from("profiles")
      .select("timezone")
      .eq("user_id", user.id)
      .maybeSingle(),
  ]);
  const timeZone = profile?.timezone ?? "UTC";

  return (
    <>
      <nav aria-label="Range" className="flex gap-2">
        {(Object.keys(RANGE_LABELS) as StatsRange[]).map((r) => (
          <Link
            key={r}
            href={r === "30d" ? "/stats" : `/stats?range=${r}`}
            aria-current={r === range ? "page" : undefined}
            className={cn(
              "flex h-9 items-center rounded-full border px-3 text-sm",
              r === range
                ? "border-foreground bg-foreground text-background"
                : "text-muted-foreground",
            )}
          >
            {RANGE_LABELS[r]}
          </Link>
        ))}
      </nav>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Cost</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-4">
          <Stat
            label="Cost per log"
            value={stats.costPerLog === null ? "–" : usd(stats.costPerLog)}
            detail={`${stats.logs} ${stats.logs === 1 ? "log" : "logs"}`}
          />
          <Stat
            label="AI calls"
            value={stats.calls.total.toLocaleString("en-US")}
            detail={[
              `${usd(stats.calls.costUsd)} total`,
              stats.calls.errors ? `${stats.calls.errors} failed` : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Caching</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-4">
          <ShareStat
            label="From saved meals"
            share={stats.cacheHitRate}
            of="logs"
          />
          <ShareStat
            label="Prompt cache"
            share={stats.promptCacheShare}
            of="calls"
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Edit rate</CardTitle>
          <p className="text-sm text-muted-foreground">
            Cards changed before saving
          </p>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-4">
          <ShareStat label="AI cards" share={stats.editRate.ai} of="cards" />
          <ShareStat
            label="Saved-meal cards"
            share={stats.editRate.cache}
            of="cards"
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Speed</CardTitle>
          <p className="text-sm text-muted-foreground">
            Median · 95th percentile
          </p>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <LatencyRow
            label="Typing to AI card"
            latency={stats.cardLatency.ai}
          />
          <LatencyRow
            label="Typing to saved-meal card"
            latency={stats.cardLatency.cache}
          />
          <LatencyRow label="One Claude call" latency={stats.callLatency} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Candidate eval cases</CardTitle>
          <p className="text-sm text-muted-foreground">
            Cards whose calories changed more than{" "}
            {Math.round(HEAVY_EDIT_CHANGE * 100)}%. Only you can see these.
            Rewrite them as made-up or public meals before adding them to the
            eval set.
          </p>
        </CardHeader>
        <CardContent>
          {stats.candidates.length === 0 ? (
            <p className="text-sm text-muted-foreground">None yet.</p>
          ) : (
            <ul className="flex flex-col divide-y">
              {stats.candidates.map((c) => (
                <li key={c.id} className="flex flex-col gap-0.5 py-3">
                  <p className="text-sm font-medium break-words">
                    {c.inputText || "Untitled meal"}
                  </p>
                  <p className="text-sm tabular-nums">
                    {Math.round(c.parsed.calories)} →{" "}
                    {Math.round(c.saved.calories)} kcal ·{" "}
                    {round1(c.parsed.protein_g)} → {round1(c.saved.protein_g)} g
                    protein
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {shortDate(c.loggedAt, timeZone)} ·{" "}
                    {c.parsedSource === "ai" ? "AI card" : "Saved meal"} ·{" "}
                    {Math.round(c.change * 100)}% change
                  </p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <MoreNutrients averages={stats.nutrients} />
    </>
  );
}

/** Secondary (#46): closed by default, plain numbers, no goals or colors. */
function MoreNutrients({ averages }: { averages: NutrientAverages }) {
  return (
    <Card>
      <details className="group">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-6 [&::-webkit-details-marker]:hidden">
          <span className="text-base font-semibold">More nutrients</span>
          <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180" />
        </summary>
        <CardContent className="flex flex-col gap-3 pt-3">
          <p className="text-sm text-muted-foreground">
            Average per day logged ({averages.days}{" "}
            {averages.days === 1 ? "day" : "days"}). Meals logged before these
            were tracked, or typed by hand, have no numbers, so averages can run
            low.
          </p>
          {averages.rows.map((r) => {
            const { name, unit } = NUTRIENT_LABELS[r.key];
            return (
              <div
                key={r.key}
                className="flex items-baseline justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm">{name}</p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {r.coverage.total
                      ? `Full numbers for ${r.coverage.count} of ${r.coverage.total} meals`
                      : "No meals yet"}
                  </p>
                </div>
                <p className="text-sm font-medium whitespace-nowrap tabular-nums">
                  {r.perDay === null ? "–" : `${r.perDay} ${unit}`}
                </p>
              </div>
            );
          })}
        </CardContent>
      </details>
    </Card>
  );
}

function Stat({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail?: string;
}) {
  return (
    <div className="min-w-0">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
      {detail ? (
        <p className="text-xs text-muted-foreground tabular-nums">{detail}</p>
      ) : null}
    </div>
  );
}

function ShareStat({
  label,
  share,
  of,
}: {
  label: string;
  share: Share;
  of: string;
}) {
  return (
    <Stat
      label={label}
      value={share.rate === null ? "–" : `${Math.round(share.rate * 100)}%`}
      detail={`${share.count} of ${share.total} ${of}`}
    />
  );
}

function LatencyRow({ label, latency }: { label: string; latency: Latency }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <p className="text-sm">
        {label}
        <span className="text-xs text-muted-foreground"> ({latency.n})</span>
      </p>
      <p className="text-sm font-medium whitespace-nowrap tabular-nums">
        {seconds(latency.p50)} · {seconds(latency.p95)}
      </p>
    </div>
  );
}

export function StatsSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-32 animate-pulse rounded-xl bg-muted" />
      ))}
    </div>
  );
}

function usd(x: number): string {
  if (x === 0) return "$0";
  if (x < 0.01) return `$${x.toFixed(4)}`;
  return `$${x.toFixed(2)}`;
}

function seconds(ms: number | null): string {
  if (ms === null) return "–";
  if (ms < 100) return "<0.1s";
  return `${(ms / 1000).toFixed(1)}s`;
}

const round1 = (x: number) => Math.round(x * 10) / 10;

function shortDate(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
  }).format(new Date(iso));
}
