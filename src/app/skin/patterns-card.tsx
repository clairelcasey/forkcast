import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DEFAULT_PATTERN_OPTIONS,
  foodPatternLine,
  lagText,
  type PatternOptions,
  type SkinPatterns,
} from "@/lib/skin/patterns";
import { cn } from "@/lib/utils";

const PERIODS = [30, 60, 90, 180, 365] as const;
const WINDOWS = [
  { label: "Same day", from: 0, to: 0 },
  { label: "Day before", from: 1, to: 1 },
  { label: "1–3 days before", from: 1, to: 3 },
  { label: "Up to a week", from: 1, to: 7 },
] as const;

/** /skin with these options; the defaults keep the address short. */
function optionsHref(o: PatternOptions): string {
  const q = new URLSearchParams();
  if (o.days !== DEFAULT_PATTERN_OPTIONS.days) q.set("days", String(o.days));
  if (
    o.lag.from !== DEFAULT_PATTERN_OPTIONS.lag.from ||
    o.lag.to !== DEFAULT_PATTERN_OPTIONS.lag.to
  ) {
    q.set("from", String(o.lag.from));
    q.set("to", String(o.lag.to));
  }
  const s = q.toString();
  return s ? `/skin?${s}#patterns` : "/skin#patterns";
}

/** "on the same day as", "1–3 days before", "on the same day as or up to 2 days before". */
function beforeText(lag: { from: number; to: number }): string {
  if (lag.from > 0) return lagText(lag);
  if (lag.to === 0) return "on the same day as";
  return `on the same day as or up to ${lag.to} day${lag.to === 1 ? "" : "s"} before`;
}

const chip =
  "flex h-9 items-center rounded-full border px-3 text-sm aria-[current=true]:border-primary aria-[current=true]:bg-primary aria-[current=true]:text-primary-foreground";

/** Foods more common before flare-ups. Patterns, not causes. */
export function PatternsCard({
  patterns,
  options,
}: {
  patterns: SkinPatterns;
  options: PatternOptions;
}) {
  return (
    <Card id="patterns">
      <CardHeader>
        <CardTitle className="text-base">Food patterns</CardTitle>
        <p className="text-sm text-muted-foreground">
          Foods eaten {beforeText(patterns.lag)} a pimple or breakout, compared
          with other days. Days without an entry count as clear.
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        <nav aria-label="Period" className="flex flex-wrap gap-2">
          {PERIODS.map((days) => (
            <Link
              key={days}
              href={optionsHref({ ...options, days })}
              aria-current={options.days === days}
              className={chip}
              scroll={false}
            >
              {days === 365 ? "1 year" : `${days} days`}
            </Link>
          ))}
        </nav>
        <nav aria-label="Foods eaten" className="flex flex-wrap gap-2">
          {WINDOWS.map((w) => (
            <Link
              key={w.label}
              href={optionsHref({
                ...options,
                lag: { from: w.from, to: w.to },
              })}
              aria-current={
                options.lag.from === w.from && options.lag.to === w.to
              }
              className={cn(chip)}
              scroll={false}
            >
              {w.label}
            </Link>
          ))}
        </nav>
        {patterns.tracked_days > 0 ? (
          <p className="text-muted-foreground tabular-nums">
            {patterns.tracked_days} days compared · {patterns.flare_days} with a
            flare-up
          </p>
        ) : null}
        {patterns.not_enough ? (
          <p>{patterns.not_enough}</p>
        ) : patterns.foods.length === 0 ? (
          <p>No food stands out yet.</p>
        ) : (
          <>
            <ul className="flex flex-col gap-2">
              {patterns.foods.map((f) => (
                <li key={f.food}>{foodPatternLine(f)}</li>
              ))}
            </ul>
            <p className="text-muted-foreground">
              These are patterns in your logs, not causes.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
