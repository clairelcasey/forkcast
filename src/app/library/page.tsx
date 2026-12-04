import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  SORT_LABELS,
  TABS,
  TAB_LABELS,
  TAB_SORTS,
  libraryHref,
  libraryParams,
  type LibraryParams,
} from "@/lib/library/library";
import { getCurrentUser } from "@/lib/supabase/server";
import { libraryPage } from "@/server/library";
import { cn } from "@/lib/utils";
import { LibraryList } from "./library-list";

export const metadata: Metadata = { title: "Library" };

type SearchParams = Promise<{
  tab?: string | string[];
  sort?: string | string[];
  q?: string | string[];
}>;

// Library (issue #73): everything Forkcast keeps for the user, read-only.
// Existing actions are linked, not rebuilt.
export default function LibraryPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <header className="flex items-center gap-2">
        <Link
          href="/"
          aria-label="Back to today"
          className="-ml-2 flex size-11 items-center justify-center rounded-md text-muted-foreground hover:bg-accent"
        >
          <ChevronLeft className="size-5" />
        </Link>
        <h1 className="text-xl font-semibold">Library</h1>
      </header>
      <Suspense
        fallback={<div className="h-72 animate-pulse rounded-xl bg-muted" />}
      >
        <Library searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const chip =
  "flex h-11 shrink-0 items-center rounded-full border px-3 text-sm hover:bg-accent";
const chipOn =
  "border-foreground bg-foreground text-background hover:bg-foreground";

// Reads cookies, so it renders inside <Suspense>.
async function Library({ searchParams }: { searchParams: SearchParams }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const p = libraryParams(await searchParams);
  const page = await libraryPage(user.id, p, null);

  return (
    <>
      <form action="/library" role="search" className="relative">
        {p.tab !== "meals" ? (
          <input type="hidden" name="tab" value={p.tab} />
        ) : null}
        {p.sort !== TAB_SORTS[p.tab][0] ? (
          <input type="hidden" name="sort" value={p.sort} />
        ) : null}
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          type="search"
          name="q"
          defaultValue={p.q}
          placeholder={`Search ${TAB_LABELS[p.tab].toLowerCase()}`}
          aria-label={`Search ${TAB_LABELS[p.tab].toLowerCase()}`}
          maxLength={80}
          enterKeyHint="search"
          className="h-11 pl-9 text-base"
        />
      </form>

      <nav aria-label="What to show" className="flex gap-2">
        {TABS.map((tab) => (
          <Link
            key={tab}
            href={libraryHref({ tab, q: p.q })}
            aria-current={tab === p.tab ? "page" : undefined}
            className={cn(chip, tab === p.tab && chipOn)}
          >
            {TAB_LABELS[tab]}
          </Link>
        ))}
      </nav>

      <div className="flex items-center gap-1 text-sm">
        <span className="text-muted-foreground">Sort:</span>
        {TAB_SORTS[p.tab].map((sort) => (
          <Link
            key={sort}
            href={libraryHref({ ...p, sort })}
            aria-current={sort === p.sort ? "true" : undefined}
            className={cn(
              "flex h-11 items-center rounded-md px-2 hover:bg-accent",
              sort === p.sort
                ? "font-medium underline underline-offset-4"
                : "text-muted-foreground",
            )}
          >
            {SORT_LABELS[sort]}
          </Link>
        ))}
      </div>

      <TabNote p={p} />

      <LibraryList
        // Restart the list whenever the tab, sort or search changes.
        key={`${p.tab}|${p.sort}|${p.q}`}
        params={p}
        initial={page}
        empty={emptyText(p)}
      />
    </>
  );
}

function TabNote({ p }: { p: LibraryParams }) {
  const note =
    p.tab === "meals" ? (
      <>
        Pictures are managed on{" "}
        <Link href="/meals" className="underline underline-offset-4">
          Saved meals
        </Link>
        .
      </>
    ) : p.tab === "recipes" ? (
      <>
        Also on{" "}
        <Link href="/recipes" className="underline underline-offset-4">
          Recipes
        </Link>
        .
      </>
    ) : p.tab === "foods" ? (
      "Database entries you've picked, with numbers per 100 g or ml."
    ) : (
      "Numbers copied from package labels and published nutrition pages."
    );
  return <p className="-mt-2 text-sm text-muted-foreground">{note}</p>;
}

function emptyText(p: LibraryParams): string {
  if (p.q) return "Nothing matches that search.";
  switch (p.tab) {
    case "meals":
      return "No saved meals yet. Meals you log are saved here for next time.";
    case "recipes":
      return "No recipes yet. Add one from a Claude chat with the Forkcast connector.";
    case "foods":
      return "No food entries yet. They're kept as you log meals.";
    case "labels":
      return "No label numbers yet.";
  }
}
