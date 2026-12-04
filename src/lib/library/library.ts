// Library (issue #73): one place to scroll through everything Forkcast keeps
// for the user. Plain code: tabs, sorts, keyset cursors and where an item's
// numbers came from. Queries live in src/server/library.ts.

import { z } from "zod";
import { mealItemSchema, type MealItem } from "@/lib/meals/item-schema";

export const TABS = ["meals", "recipes", "foods", "labels"] as const;
export type Tab = (typeof TABS)[number];

export const TAB_LABELS: Record<Tab, string> = {
  meals: "Meals",
  recipes: "Recipes",
  foods: "Foods",
  labels: "Labels",
};

export const SORTS = ["name", "used", "recent"] as const;
export type Sort = (typeof SORTS)[number];

export const SORT_LABELS: Record<Sort, string> = {
  name: "Name",
  used: "Most used",
  recent: "Recent",
};

/** Sorts each tab offers. Recipes and foods don't count uses. */
export const TAB_SORTS: Record<Tab, readonly Sort[]> = {
  meals: ["recent", "used", "name"],
  recipes: ["name", "recent"],
  foods: ["name", "recent"],
  labels: ["recent", "used", "name"],
};

/** Rows per page. */
export const PAGE_SIZE = 30;
/** Matches shown for a search (no further pages). */
export const SEARCH_LIMIT = 50;
export const MAX_QUERY = 80;

export type LibraryParams = { tab: Tab; sort: Sort; q: string };

const pick = <T extends string>(
  value: unknown,
  allowed: readonly T[],
): T | null =>
  typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : null;

/** Reads ?tab=&sort=&q= leniently: anything unknown falls back to defaults. */
export function libraryParams(sp: {
  tab?: string | string[];
  sort?: string | string[];
  q?: string | string[];
}): LibraryParams {
  const first = (v: string | string[] | undefined) =>
    Array.isArray(v) ? v[0] : v;
  const tab = pick(first(sp.tab), TABS) ?? "meals";
  const sort = pick(first(sp.sort), TAB_SORTS[tab]) ?? TAB_SORTS[tab][0];
  const q = (first(sp.q) ?? "").trim().slice(0, MAX_QUERY);
  return { tab, sort, q };
}

/** The page's address for these params (defaults left out). */
export function libraryHref(p: Partial<LibraryParams>): string {
  const params = new URLSearchParams();
  const tab = p.tab ?? "meals";
  if (tab !== "meals") params.set("tab", tab);
  if (p.sort && p.sort !== TAB_SORTS[tab][0]) params.set("sort", p.sort);
  if (p.q) params.set("q", p.q);
  const s = params.toString();
  return s ? `/library?${s}` : "/library";
}

// ---------------------------------------------------------------------------
// Keyset pagination

/** Where the last page ended: its sort value and id (ties broken by id). */
export type Cursor = { v: string | number | null; id: string };

const cursorSchema = z.object({
  v: z.union([z.string().max(300), z.number(), z.null()]),
  id: z.uuid(),
});

export const encodeCursor = (c: Cursor) =>
  Buffer.from(JSON.stringify(c)).toString("base64url");

export function decodeCursor(s: string | null | undefined): Cursor | null {
  if (!s || s.length > 600) return null;
  try {
    const parsed = cursorSchema.safeParse(
      JSON.parse(Buffer.from(s, "base64url").toString("utf8")),
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** A value quoted for a PostgREST filter (commas, dots and parens are safe). */
export const pgrstQuote = (v: string | number) =>
  typeof v === "number"
    ? String(v)
    : `"${v.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;

export type SortColumn = {
  column: string;
  ascending: boolean;
  /** Nulls sort last either way. */
  nullable: boolean;
};

/**
 * PostgREST `or` filter for the rows after `cursor`, ordered by
 * `column` then `id` ascending, nulls last.
 */
export function keysetFilter(col: SortColumn, cursor: Cursor): string {
  const id = pgrstQuote(cursor.id);
  const c = col.column;
  if (cursor.v === null) return `and(${c}.is.null,id.gt.${id})`;
  const v = pgrstQuote(cursor.v);
  const parts = [
    `${c}.${col.ascending ? "gt" : "lt"}.${v}`,
    `and(${c}.eq.${v},id.gt.${id})`,
  ];
  if (col.nullable) parts.push(`${c}.is.null`);
  return parts.join(",");
}

/** A pattern for `ilike` matching `q` anywhere, with wildcards escaped. */
export const containsPattern = (q: string) =>
  `%${q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;

// ---------------------------------------------------------------------------
// Where an item's numbers came from

export type ItemSource =
  | { kind: "usda"; id: string; name: string; url: string }
  | { kind: "database"; provider: string; id: string; name: string }
  | { kind: "label"; label: "package" | "published"; url: string | null }
  | { kind: "manual" };

export const usdaUrl = (fdcId: string) =>
  `https://fdc.nal.usda.gov/food-details/${encodeURIComponent(fdcId)}/nutrients`;

export function itemSource(item: MealItem): ItemSource {
  if (item.label)
    return {
      kind: "label",
      label: item.label.kind,
      url: item.label.source_url,
    };
  if (item.food) {
    const { provider, providerId, name } = item.food;
    return provider === "usda"
      ? { kind: "usda", id: providerId, name, url: usdaUrl(providerId) }
      : { kind: "database", provider, id: providerId, name };
  }
  return { kind: "manual" };
}

export function sourceText(s: ItemSource): string {
  switch (s.kind) {
    case "usda":
      return `USDA ${s.id}`;
    case "database":
      return `${s.provider} ${s.id}`;
    case "label":
      return s.label === "package" ? "Package label" : "Published numbers";
    case "manual":
      return "Entered by hand";
  }
}

// ---------------------------------------------------------------------------
// Label foods: printed numbers stored on saved meals' items

export type LabelFood = {
  key: string;
  name: string;
  quantity: string;
  labelKind: "package" | "published";
  source_url: string | null;
  /** Per `quantity`, as printed. */
  calories: number;
  protein_g: number;
  /** Saved meals that use it (newest first) and how often they were logged. */
  meals: { id: string; name: string }[];
  use_count: number;
  last_used_at: string | null;
};

export type LabelMealRow = {
  id: string;
  name: string;
  items: unknown;
  use_count: number;
  last_used_at: string | null;
};

const labelKey = (item: MealItem) =>
  [
    item.name.trim().toLowerCase(),
    item.quantity.trim().toLowerCase(),
    item.label?.source_url ?? "",
    item.calories,
    item.protein_g,
  ].join("|");

/**
 * Label items across saved meals, one row per distinct item (same name,
 * serving, link and numbers). Items that don't validate are left out.
 */
export function labelFoods(rows: LabelMealRow[]): LabelFood[] {
  const out = new Map<string, LabelFood>();
  for (const row of rows) {
    if (!Array.isArray(row.items)) continue;
    for (const raw of row.items) {
      const parsed = mealItemSchema.safeParse(raw);
      if (!parsed.success || !parsed.data.label) continue;
      const item = parsed.data;
      const key = labelKey(item);
      const food = out.get(key) ?? {
        key,
        name: item.name,
        quantity: item.quantity,
        labelKind: item.label!.kind,
        source_url: item.label!.source_url,
        calories: item.calories,
        protein_g: item.protein_g,
        meals: [],
        use_count: 0,
        last_used_at: null,
      };
      if (!food.meals.some((m) => m.id === row.id)) {
        food.meals.push({ id: row.id, name: row.name });
        food.use_count += row.use_count;
      }
      if (
        row.last_used_at &&
        (!food.last_used_at || row.last_used_at > food.last_used_at)
      )
        food.last_used_at = row.last_used_at;
      out.set(key, food);
    }
  }
  return [...out.values()];
}

const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name, "en", { sensitivity: "base" });

/** Label foods filtered by `q` (substring) and sorted. */
export function filterLabelFoods(
  foods: LabelFood[],
  q: string,
  sort: Sort,
): LabelFood[] {
  const needle = q.trim().toLowerCase();
  const hits = needle
    ? foods.filter((f) => f.name.toLowerCase().includes(needle))
    : [...foods];
  const recent = (f: LabelFood) => f.last_used_at ?? "";
  return hits.sort((a, b) => {
    if (sort === "used" && a.use_count !== b.use_count)
      return b.use_count - a.use_count;
    if (sort === "recent" && recent(a) !== recent(b))
      return recent(a) < recent(b) ? 1 : -1;
    return byName(a, b) || a.key.localeCompare(b.key);
  });
}

// ---------------------------------------------------------------------------
// Database foods (the `foods` table): numbers per basis amount

/** "per 100 g", or "per 1 cup (240 ml)"-style household measure text. */
export function basisText(amount: number | null, unit: string | null) {
  if (!amount || !unit) return "";
  return `per ${Number(amount.toFixed(1))} ${unit}`;
}

const foodRawSchema = z
  .object({
    serving: z
      .object({
        amount: z.number(),
        unit: z.string(),
        label: z.string().nullable(),
      })
      .nullable()
      .optional(),
  })
  .partial();

/** The household measure kept with a food entry, e.g. "1 cup (158 g)". */
export function householdMeasure(raw: unknown): string | null {
  const parsed = foodRawSchema.safeParse(raw);
  const s = parsed.success ? parsed.data.serving : null;
  if (!s) return null;
  const amount = `${Number(s.amount.toFixed(1))} ${s.unit}`;
  return s.label ? `${s.label} (${amount})` : amount;
}
