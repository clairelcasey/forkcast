"use client";

import { useOptimistic, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, LoaderCircle } from "lucide-react";
import { addDays, dayHref, dayLabel, earliestDate } from "@/lib/meals/days";

/**
 * ‹ Yesterday › — moves between today and the last week. The label moves at
 * once on a tap, and the day's content dims until the new day arrives, so a
 * slow connection still shows that something is happening.
 */
export function DaySwitch({
  date,
  today,
  children,
}: {
  date: string;
  today: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // The day being opened; goes back to `date` once the page for it arrives.
  const [shown, setShown] = useOptimistic(date);

  const go = (target: string) => (e: React.MouseEvent<HTMLAnchorElement>) => {
    // Let new-tab clicks behave like a normal link.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    e.preventDefault();
    startTransition(() => {
      setShown(target);
      router.push(dayHref(target, today));
    });
  };

  const arrow =
    "flex size-11 items-center justify-center rounded-md text-muted-foreground hover:bg-accent";
  const previous = addDays(shown, -1);
  const next = addDays(shown, 1);

  return (
    <>
      <nav aria-label="Day" className="-my-2 flex items-center justify-between">
        {shown > earliestDate(today) ? (
          <Link
            href={dayHref(previous, today)}
            onClick={go(previous)}
            className={arrow}
            aria-label="Previous day"
          >
            <ChevronLeft className="size-5" />
          </Link>
        ) : (
          <span className="size-11" />
        )}
        <div className="flex flex-col items-center">
          <p className="relative text-sm font-medium" aria-live="polite">
            {dayLabel(shown, today)}
            <LoaderCircle
              aria-hidden
              className={`absolute top-0.5 left-full ml-1.5 size-3.5 animate-spin text-muted-foreground transition-opacity ${pending ? "opacity-100" : "opacity-0"}`}
            />
          </p>
          {shown !== today ? (
            <Link
              href="/"
              onClick={go(today)}
              className="text-xs text-muted-foreground underline"
            >
              Back to today
            </Link>
          ) : null}
        </div>
        {shown < today ? (
          <Link
            href={dayHref(next, today)}
            onClick={go(next)}
            className={arrow}
            aria-label="Next day"
          >
            <ChevronRight className="size-5" />
          </Link>
        ) : (
          <span className="size-11" />
        )}
      </nav>
      <div
        aria-busy={pending}
        className={`flex flex-col gap-6 transition-opacity ${pending ? "pointer-events-none opacity-50 delay-100" : ""}`}
      >
        {children}
      </div>
    </>
  );
}
