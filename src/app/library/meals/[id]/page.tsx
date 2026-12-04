import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronLeft, ExternalLink } from "lucide-react";
import { MealPicture } from "@/components/meal-picture";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { itemSource, sourceText } from "@/lib/library/library";
import type { MealItem } from "@/lib/meals/item-schema";
import { getCurrentUser } from "@/lib/supabase/server";
import { savedMealDetail, type SavedMealVersion } from "@/server/library";

export const metadata: Metadata = { title: "Saved meal" };

// One saved meal in the library (issue #73): its items and where each
// item's numbers came from, with older versions collapsed.
export default function SavedMealPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <Suspense
        fallback={<div className="h-72 animate-pulse rounded-xl bg-muted" />}
      >
        <SavedMeal params={params} />
      </Suspense>
    </main>
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const round = (x: number) => Math.round(x);

/** "Dec 3, 2026" (dates are stored in UTC; close enough for a list). */
const dateText = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

// Reads cookies, so it renders inside <Suspense>.
async function SavedMeal({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!UUID.test(id)) notFound();
  const meal = await savedMealDetail(user.id, id);
  if (!meal) notFound();

  return (
    <>
      <header className="flex items-start gap-2">
        <Link
          href="/library"
          aria-label="Back to the library"
          className="-ml-2 flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent"
        >
          <ChevronLeft className="size-5" />
        </Link>
        <div className="flex min-w-0 flex-col gap-1 pt-2">
          <h1 className="text-xl font-semibold break-words">{meal.name}</h1>
          <p className="text-sm text-muted-foreground">
            {meal.nickname ? `“${meal.nickname}” · ` : ""}
            Version {meal.version}
            {meal.superseded ? " (replaced by a newer version)" : ""}
          </p>
        </div>
      </header>

      {meal.picture ? <MealPicture src={meal.picture} size="hero" /> : null}

      <Card>
        <CardContent className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-sm text-muted-foreground">Calories</p>
              <p className="text-2xl font-semibold tabular-nums">
                {round(meal.calories)}
                <span className="text-base font-normal"> kcal</span>
              </p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Protein</p>
              <p className="text-2xl font-semibold tabular-nums">
                {round(meal.protein_g)}
                <span className="text-base font-normal">g</span>
              </p>
            </div>
          </div>
          <p className="text-sm text-muted-foreground">
            {meal.use_count === 0
              ? "Not logged yet"
              : meal.use_count === 1
                ? "Logged once"
                : `Logged ${meal.use_count} times`}
            {meal.last_used_at ? ` · last ${dateText(meal.last_used_at)}` : ""}
          </p>
          {meal.superseded ? null : (
            <Link
              href={`/?log=${encodeURIComponent(meal.nickname ?? meal.name)}`}
              className={buttonVariants({ className: "h-11" })}
            >
              Log again
            </Link>
          )}
          <div className="flex flex-wrap gap-x-4 text-sm">
            {meal.recipeId ? (
              <Link
                href={`/recipes/${meal.recipeId}`}
                className="flex h-11 items-center underline underline-offset-4"
              >
                Recipe page
              </Link>
            ) : null}
            <Link
              href="/meals"
              className="flex h-11 items-center underline underline-offset-4"
            >
              Pictures
            </Link>
          </div>
        </CardContent>
      </Card>

      <section className="flex flex-col gap-2">
        <h2 className="font-medium">Items</h2>
        <ItemList items={meal.items} />
      </section>

      {meal.older.length > 0 ? (
        <details className="rounded-xl border">
          <summary className="flex min-h-11 cursor-pointer items-center px-4 py-3 text-sm font-medium">
            Older versions ({meal.older.length})
          </summary>
          <div className="flex flex-col gap-4 px-4 pb-4">
            {meal.older.map((v) => (
              <OlderVersion key={v.id} v={v} />
            ))}
          </div>
        </details>
      ) : null}
    </>
  );
}

function OlderVersion({ v }: { v: SavedMealVersion }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm text-muted-foreground tabular-nums">
        Version {v.version} · {dateText(v.created_at)} · {round(v.calories)}{" "}
        kcal · {round(v.protein_g)}g protein
      </h3>
      <ItemList items={v.items} />
    </section>
  );
}

function ItemList({ items }: { items: MealItem[] }) {
  if (items.length === 0)
    return <p className="text-sm text-muted-foreground">No items stored.</p>;
  return (
    <ul className="divide-y rounded-xl border">
      {items.map((item, i) => (
        <li key={i} className="flex flex-col gap-0.5 px-4 py-3">
          <span className="font-medium break-words">{item.name}</span>
          <span className="text-sm text-muted-foreground tabular-nums">
            {item.quantity ? `${item.quantity} · ` : ""}
            {round(item.calories * item.portion)} kcal ·{" "}
            {round(item.protein_g * item.portion)}g protein
            {item.portion !== 1 ? ` (×${item.portion})` : ""}
          </span>
          <ItemSourceLine item={item} />
        </li>
      ))}
    </ul>
  );
}

function ItemSourceLine({ item }: { item: MealItem }) {
  const s = itemSource(item);
  const url = s.kind === "usda" ? s.url : s.kind === "label" ? s.url : null;
  return (
    <span className="text-xs text-muted-foreground">
      {url ? (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center gap-1 underline underline-offset-4"
        >
          {sourceText(s)}
          <ExternalLink className="size-3 shrink-0" aria-hidden />
        </a>
      ) : (
        sourceText(s)
      )}
      {s.kind === "usda" ? (
        <span className="block break-words">{s.name}</span>
      ) : null}
    </span>
  );
}
