import { Suspense } from "react";
import Link from "next/link";
import { ServiceWorker } from "./service-worker";
import { SignOutButton } from "./sign-out-button";
import { Today, TodaySkeleton, type HomeSearchParams } from "./today";

// Home screen: the log box, then today's remaining targets and meals.
export default function HomePage({
  searchParams,
}: {
  searchParams: HomeSearchParams;
}) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Forkcast</h1>
        <div className="flex items-center">
          <Link
            href="/library"
            className="flex h-11 items-center rounded-md px-1 text-sm text-muted-foreground hover:bg-accent"
          >
            Library
          </Link>
          <Link
            href="/skin"
            className="flex h-11 items-center rounded-md px-1 text-sm text-muted-foreground hover:bg-accent"
          >
            Skin
          </Link>
          <Link
            href="/stats"
            className="flex h-11 items-center rounded-md px-1 text-sm text-muted-foreground hover:bg-accent"
          >
            Stats
          </Link>
          <Link
            href="/account"
            className="flex h-11 items-center rounded-md px-1 text-sm text-muted-foreground hover:bg-accent"
          >
            Account
          </Link>
          <SignOutButton />
        </div>
      </header>

      <Suspense fallback={<TodaySkeleton />}>
        <Today searchParams={searchParams} />
      </Suspense>
      <ServiceWorker />
    </main>
  );
}
