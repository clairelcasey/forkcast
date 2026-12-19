import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  foodPatternLine,
  LAG_DAYS,
  type SkinPatterns,
} from "@/lib/skin/patterns";

/** Foods more common before flare-ups. Patterns, not causes. */
export function PatternsCard({ patterns }: { patterns: SkinPatterns }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Food patterns</CardTitle>
        <p className="text-sm text-muted-foreground">
          Foods eaten 1–{LAG_DAYS} days before a pimple or breakout, compared
          with other days. Days without an entry count as clear.
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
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
