"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { ChevronRight, ExternalLink, Loader2 } from "lucide-react";
import { MealPicture } from "@/components/meal-picture";
import { Button } from "@/components/ui/button";
import type { LibraryParams } from "@/lib/library/library";
import type {
  FoodRow,
  LabelRow,
  LibraryPage,
  LibraryRow,
  MealRow,
  RecipeRow,
} from "@/server/library";
import { loadLibraryPage } from "./actions";

/**
 * The library's rows. More load as the end of the list scrolls into view
 * (or with the button, which also works without scrolling).
 */
export function LibraryList({
  params,
  initial,
  empty,
}: {
  params: LibraryParams;
  initial: LibraryPage;
  empty: string;
}) {
  const [rows, setRows] = useState(initial.rows);
  const [next, setNext] = useState(initial.next);
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();
  const sentinel = useRef<HTMLDivElement>(null);

  const loadMore = useCallback(() => {
    if (!next || pending) return;
    setFailed(false);
    startTransition(async () => {
      try {
        const page = await loadLibraryPage(params, next);
        setRows((r) => {
          const seen = new Set(r.map(rowKey));
          return [...r, ...page.rows.filter((x) => !seen.has(rowKey(x)))];
        });
        setNext(page.next);
      } catch {
        setFailed(true);
      }
    });
  }, [next, pending, params]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || !next || failed) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) loadMore();
      },
      { rootMargin: "400px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [next, failed, loadMore]);

  if (rows.length === 0)
    return <p className="text-sm text-muted-foreground">{empty}</p>;

  return (
    <>
      <ul className="divide-y rounded-xl border" aria-label="Library">
        {rows.map((row) => (
          <li key={rowKey(row)}>
            <Row row={row} />
          </li>
        ))}
      </ul>
      {params.q && rows.length >= 50 ? (
        <p className="text-sm text-muted-foreground">
          Showing the first 50 matches.
        </p>
      ) : null}
      {next ? (
        <div ref={sentinel} className="flex flex-col items-center gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-11"
            disabled={pending}
            onClick={loadMore}
          >
            {pending ? <Loader2 className="size-4 animate-spin" /> : null}
            Show more
          </Button>
          {failed ? (
            <p role="status" className="text-sm text-muted-foreground">
              Couldn&apos;t load more. Try again.
            </p>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

const rowKey = (row: LibraryRow) =>
  `${row.kind}:${row.kind === "label" ? row.key : row.id}`;

function Row({ row }: { row: LibraryRow }) {
  switch (row.kind) {
    case "meal":
      return <MealItemRow meal={row} />;
    case "recipe":
      return <RecipeItemRow recipe={row} />;
    case "food":
      return <FoodItemRow food={row} />;
    case "label":
      return <LabelItemRow food={row} />;
  }
}

const loggedText = (n: number) =>
  n === 0 ? "Not logged yet" : n === 1 ? "Logged once" : `Logged ${n}×`;

const numbers = (calories: number, protein: number) =>
  `${Math.round(calories)} kcal · ${Math.round(protein)}g protein`;

/** "Dec 3" in the phone's own time zone. */
function shortDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

function Thumb({ src }: { src: string | null }) {
  return src ? (
    <MealPicture src={src} size="md" />
  ) : (
    <span aria-hidden className="size-10 shrink-0 rounded-md bg-muted" />
  );
}

function Badge({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded-full border px-1.5 py-px text-xs text-muted-foreground">
      {children}
    </span>
  );
}

function MealItemRow({ meal }: { meal: MealRow }) {
  return (
    <Link
      href={`/library/meals/${meal.id}`}
      className="flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-accent"
    >
      <Thumb src={meal.picture} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate font-medium">{meal.name}</span>
        <span className="text-sm text-muted-foreground tabular-nums">
          {numbers(meal.calories, meal.protein_g)}
        </span>
        <span className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
          <span suppressHydrationWarning>
            {loggedText(meal.use_count)}
            {meal.last_used_at ? ` · last ${shortDate(meal.last_used_at)}` : ""}
          </span>
          {meal.nickname ? <Badge>&ldquo;{meal.nickname}&rdquo;</Badge> : null}
          {meal.recipeId ? <Badge>Recipe</Badge> : null}
          {meal.hasLabel ? <Badge>label numbers</Badge> : null}
          {meal.fromClaude ? <Badge>from Claude</Badge> : null}
        </span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
    </Link>
  );
}

function hostname(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function RecipeItemRow({ recipe }: { recipe: RecipeRow }) {
  const host = recipe.source_url ? hostname(recipe.source_url) : null;
  return (
    <div className="flex items-center">
      <Link
        href={`/recipes/${recipe.id}`}
        className="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-3 pr-2 pl-4 hover:bg-accent"
      >
        <Thumb src={recipe.picture} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate font-medium">{recipe.title}</span>
          <span className="text-sm text-muted-foreground tabular-nums">
            {recipe.per_serving
              ? `${numbers(recipe.per_serving.calories, recipe.per_serving.protein_g)} per serving`
              : null}
          </span>
          <span className="text-xs text-muted-foreground">
            {recipe.servings} servings{host ? ` · ${host}` : ""}
          </span>
        </span>
      </Link>
      {recipe.source_url && host ? (
        <a
          href={recipe.source_url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Open the recipe page for ${recipe.title}`}
          className="mr-2 flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent"
        >
          <ExternalLink className="size-4" />
        </a>
      ) : null}
    </div>
  );
}

const details =
  "group [&_summary::-webkit-details-marker]:hidden [&>summary]:list-none";

function Summary({
  title,
  sub,
  line,
}: {
  title: string;
  sub?: string | null;
  line: string;
}) {
  return (
    <summary className="flex min-h-14 cursor-pointer items-center gap-3 px-4 py-3 hover:bg-accent">
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate font-medium">{title}</span>
        {sub ? (
          <span className="truncate text-xs text-muted-foreground">{sub}</span>
        ) : null}
        <span className="text-sm text-muted-foreground tabular-nums">
          {line}
        </span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
    </summary>
  );
}

function SourceLink({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-11 items-center gap-1 break-all underline underline-offset-4"
    >
      {children}
      <ExternalLink className="size-3.5 shrink-0" aria-hidden />
    </a>
  );
}

function FoodItemRow({ food }: { food: FoodRow }) {
  return (
    <details className={details}>
      <Summary
        title={food.name}
        sub={food.brand}
        line={`${numbers(food.calories, food.protein_g)} ${food.basis}`}
      />
      <dl className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1 px-4 pb-3 text-sm">
        <dt className="text-muted-foreground">Source</dt>
        <dd className="min-w-0">
          {food.url ? (
            <SourceLink href={food.url}>USDA {food.provider_id}</SourceLink>
          ) : (
            `${food.provider} ${food.provider_id}`
          )}
        </dd>
        {food.entryKind ? (
          <>
            <dt className="text-muted-foreground">Type</dt>
            <dd>{food.entryKind}</dd>
          </>
        ) : null}
        {food.measure ? (
          <>
            <dt className="text-muted-foreground">Serving</dt>
            <dd>{food.measure}</dd>
          </>
        ) : null}
      </dl>
    </details>
  );
}

function LabelItemRow({ food }: { food: LabelRow }) {
  return (
    <details className={details}>
      <Summary
        title={food.name}
        line={`${numbers(food.calories, food.protein_g)} per ${food.quantity || "serving"}`}
      />
      <dl className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1 px-4 pb-3 text-sm">
        <dt className="text-muted-foreground">Source</dt>
        <dd className="min-w-0">
          {food.labelKind === "package" ? "Package label" : "Published numbers"}
        </dd>
        {food.source_url ? (
          <>
            <dt className="text-muted-foreground">Link</dt>
            <dd className="min-w-0">
              <SourceLink href={food.source_url}>
                {hostname(food.source_url) ?? "Open"}
              </SourceLink>
            </dd>
          </>
        ) : null}
        <dt className="self-start pt-3 text-muted-foreground">Used in</dt>
        <dd className="flex min-w-0 flex-col">
          {food.meals.map((m) => (
            <Link
              key={m.id}
              href={`/library/meals/${m.id}`}
              className="flex min-h-11 items-center truncate underline underline-offset-4"
            >
              {m.name}
            </Link>
          ))}
        </dd>
      </dl>
    </details>
  );
}
