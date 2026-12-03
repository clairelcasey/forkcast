import { Suspense } from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { StatsSkeleton, StatsView } from "./stats-view";

// AI quality and cost: calls, cost per log, cache rates, edit rate,
// latency, and heavily edited cards to rewrite as eval cases.
export default function StatsPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string | string[] }>;
}) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <header className="flex items-center gap-2">
        <Link
          href="/"
          aria-label="Back to today"
          className="-ml-2 flex size-11 items-center justify-center rounded-md text-muted-foreground hover:bg-accent"
        >
          <ChevronLeft className="size-5" />
        </Link>
        <h1 className="text-xl font-semibold">Stats</h1>
      </header>
      <Suspense fallback={<StatsSkeleton />}>
        <StatsView searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
