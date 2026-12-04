import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { WeeklyReview } from "@/lib/review/weekly";

const MONTH = new Intl.DateTimeFormat("en-US", {
  month: "short",
  timeZone: "UTC",
});

/** "Nov 23 – 29", or "Nov 30 – Dec 6" across months. */
export function weekLabel(start: string, end: string): string {
  const s = new Date(`${start}T00:00:00Z`);
  const e = new Date(`${end}T00:00:00Z`);
  const sm = MONTH.format(s);
  const em = MONTH.format(e);
  return sm === em
    ? `${sm} ${s.getUTCDate()} – ${e.getUTCDate()}`
    : `${sm} ${s.getUTCDate()} – ${em} ${e.getUTCDate()}`;
}

/** Last week at a glance: the trend first, then averages, then one tip. */
export function WeeklyReviewCard({ review }: { review: WeeklyReview }) {
  const cache = review.cacheHitRate;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Last week</CardTitle>
        <p className="text-sm text-muted-foreground">
          {weekLabel(review.start, review.end)} · {review.daysLogged} of 7 days
          logged
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <p className="text-xl font-semibold">{review.headline}</p>
        <div className="grid grid-cols-2 gap-4">
          <Average
            label="Protein"
            value={review.protein ? `${review.protein.average}g` : "–"}
            note={
              review.protein
                ? `a day · target ${review.protein.target}g`
                : "no logs"
            }
          />
          <Average
            label="Calories"
            value={
              review.calories
                ? review.calories.average.toLocaleString("en-US")
                : "–"
            }
            note={
              review.calories
                ? `a day · target ${review.calories.target.toLocaleString("en-US")}`
                : "target after a few weeks of logs"
            }
          />
          <Average
            label="Fiber"
            value={review.fiber ? `${review.fiber.average}g` : "–"}
            note={
              review.fiber
                ? `a day · goal ${review.fiber.target}g`
                : "no fiber numbers"
            }
          />
          <Average
            label="From saved meals"
            value={
              cache.rate === null ? "–" : `${Math.round(cache.rate * 100)}%`
            }
            note={`${cache.count} of ${cache.total} logs`}
          />
        </div>
        <p className="rounded-md bg-muted px-3 py-2 text-sm">
          {review.suggestion}
        </p>
      </CardContent>
    </Card>
  );
}

function Average({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note: string;
}) {
  return (
    <div>
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
      <p className="text-xs text-muted-foreground tabular-nums">{note}</p>
    </div>
  );
}
