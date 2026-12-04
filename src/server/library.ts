import "server-only";
import {
  PAGE_SIZE,
  SEARCH_LIMIT,
  basisText,
  containsPattern,
  decodeCursor,
  encodeCursor,
  filterLabelFoods,
  householdMeasure,
  keysetFilter,
  labelFoods,
  pgrstQuote,
  usdaUrl,
  type LabelFood,
  type LibraryParams,
  type SortColumn,
} from "@/lib/library/library";
import { mealItemSchema, type MealItem } from "@/lib/meals/item-schema";
import { createClient } from "@/lib/supabase/server";
import { pictureUrls, sourceOfRow } from "./meal-pictures";
import { listRecipes } from "./recipes";

// Library (issue #73). Read-only, and every query runs as the user under RLS
// (no service role), so another user's rows never show up.

export type MealRow = {
  kind: "meal";
  id: string;
  name: string;
  nickname: string | null;
  calories: number;
  protein_g: number;
  use_count: number;
  last_used_at: string | null;
  picture: string | null;
  recipeId: string | null;
  hasLabel: boolean;
  fromClaude: boolean;
};

export type RecipeRow = {
  kind: "recipe";
  id: string;
  title: string;
  source_url: string | null;
  servings: number;
  per_serving: { calories: number; protein_g: number } | null;
  picture: string | null;
};

export type FoodRow = {
  kind: "food";
  id: string;
  name: string;
  brand: string | null;
  provider: string;
  provider_id: string;
  /** USDA page for the entry. */
  url: string | null;
  entryKind: string | null;
  basis: string;
  calories: number;
  protein_g: number;
  measure: string | null;
};

export type LabelRow = { kind: "label" } & LabelFood;

export type LibraryRow = MealRow | RecipeRow | FoodRow | LabelRow;

export type LibraryPage = {
  rows: LibraryRow[];
  /** Pass back to load the next page; null at the end (and for searches). */
  next: string | null;
};

type Order = SortColumn & {
  cursorOf: (row: Record<string, unknown>) => string | number | null;
};

const col = (column: string, ascending: boolean, nullable: boolean): Order => ({
  column,
  ascending,
  nullable,
  cursorOf: (row) => (row[column] as string | number | null) ?? null,
});

const MEAL_ORDER: Record<LibraryParams["sort"], Order> = {
  recent: col("last_used_at", false, true),
  used: col("use_count", false, false),
  name: col("name", true, false),
};

const RECENT_UPDATED = col("updated_at", false, false);
const BY_NAME = col("name", true, false);
const BY_TITLE = col("title", true, false);

/** One page of the library for these params. */
export async function libraryPage(
  userId: string,
  p: LibraryParams,
  cursor: string | null,
): Promise<LibraryPage> {
  switch (p.tab) {
    case "meals":
      return mealsPage(userId, p, cursor);
    case "recipes":
      return recipesPage(userId, p, cursor);
    case "foods":
      return foodsPage(userId, p, cursor);
    case "labels":
      return labelsPage(userId, p, cursor);
  }
}

/** Ordered, keyset-paged select over `query` (already filtered to the user). */
function paged<
  Q extends {
    or(filter: string): Q;
    order(
      column: string,
      options: { ascending: boolean; nullsFirst?: boolean },
    ): Q;
    limit(n: number): Q;
  },
>(query: Q, order: Order, p: LibraryParams, cursor: string | null): Q {
  let q = query;
  const c = p.q ? null : decodeCursor(cursor);
  if (c) q = q.or(keysetFilter(order, c));
  return q
    .order(order.column, { ascending: order.ascending, nullsFirst: false })
    .order("id", { ascending: true })
    .limit(p.q ? SEARCH_LIMIT : PAGE_SIZE + 1);
}

/** Splits off the extra row that says there's a next page. */
function pageOf<T extends Record<string, unknown> & { id: string }>(
  rows: T[],
  order: Order,
  searching: boolean,
): { rows: T[]; next: string | null } {
  if (searching || rows.length <= PAGE_SIZE) return { rows, next: null };
  const page = rows.slice(0, PAGE_SIZE);
  const last = page[page.length - 1];
  return {
    rows: page,
    next: encodeCursor({ v: order.cursorOf(last), id: last.id }),
  };
}

const MEAL_COLUMNS =
  "id, name, nickname, items, calories, protein_g, use_count, last_used_at, recipe_id, photo_path, recipes(image_url)";

async function mealsPage(
  userId: string,
  p: LibraryParams,
  cursor: string | null,
): Promise<LibraryPage> {
  const supabase = await createClient();
  const order = MEAL_ORDER[p.sort];
  const active = () =>
    supabase
      .from("saved_meals")
      .select(MEAL_COLUMNS)
      .eq("user_id", userId)
      .is("superseded_by", null)
      .eq("archived", false);

  let rows;
  if (p.q) {
    // Fuzzy matches first (pg_trgm, as in the type-ahead), then plain
    // substring matches on the name or nickname.
    const pattern = pgrstQuote(containsPattern(p.q));
    const [fuzzy, plain] = await Promise.all([
      supabase.rpc("search_saved_meals", {
        p_query: p.q.toLowerCase(),
        p_limit: 10,
      }),
      paged(
        active().or(`name.ilike.${pattern},nickname.ilike.${pattern}`),
        order,
        p,
        null,
      ),
    ]);
    if (plain.error) throw new Error(`library meals: ${plain.error.code}`);
    const fuzzyIds = (fuzzy.data ?? [])
      .filter((m) => m.score >= 0.4)
      .map((m) => m.id);
    const plainIds = new Set((plain.data ?? []).map((m) => m.id));
    const extra = fuzzyIds.filter((id) => !plainIds.has(id));
    const extraRows = extra.length
      ? ((await active().in("id", extra)).data ?? [])
      : [];
    const rank = new Map(fuzzyIds.map((id, i) => [id, i]));
    rows = [
      ...[...(plain.data ?? []), ...extraRows]
        .filter((r) => rank.has(r.id))
        .sort((a, b) => rank.get(a.id)! - rank.get(b.id)!),
      ...(plain.data ?? []).filter((r) => !rank.has(r.id)),
    ].slice(0, SEARCH_LIMIT);
  } else {
    const { data, error } = await paged(active(), order, p, cursor);
    if (error) throw new Error(`library meals: ${error.code}`);
    rows = data ?? [];
  }

  const page = pageOf(rows, order, p.q !== "");
  const ids = page.rows.map((r) => r.id);
  const [urls, viaClaude] = await Promise.all([
    pictureUrls(page.rows.map(sourceOfRow)),
    connectorMealIds(ids),
  ]);
  return {
    next: page.next,
    rows: page.rows.map((r, i) => ({
      kind: "meal",
      id: r.id,
      name: r.name,
      nickname: r.nickname,
      calories: Number(r.calories),
      protein_g: Number(r.protein_g),
      use_count: r.use_count,
      last_used_at: r.last_used_at,
      picture: urls[i],
      recipeId: r.recipe_id,
      hasLabel: itemsOf(r.items).some((it) => it.label),
      fromClaude: viaClaude.has(r.id),
    })),
  };
}

/** Saved meals (by id) that were logged at least once from Claude. */
async function connectorMealIds(ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("meal_logs")
    .select("saved_meal_id")
    .in("saved_meal_id", ids)
    .eq("via", "connector");
  if (error) console.error("library via failed", error.code);
  return new Set((data ?? []).map((r) => r.saved_meal_id!));
}

/** A meal's items; ones that don't validate are left out. */
export function itemsOf(items: unknown): MealItem[] {
  if (!Array.isArray(items)) return [];
  return items.flatMap((it) => {
    const parsed = mealItemSchema.safeParse(it);
    return parsed.success ? [parsed.data] : [];
  });
}

async function recipesPage(
  userId: string,
  p: LibraryParams,
  cursor: string | null,
): Promise<LibraryPage> {
  const supabase = await createClient();
  const order = p.sort === "recent" ? RECENT_UPDATED : BY_TITLE;
  let query = supabase
    .from("recipes")
    .select("id, title, updated_at")
    .eq("user_id", userId)
    .eq("archived", false);
  if (p.q) query = query.ilike("title", containsPattern(p.q));
  const { data, error } = await paged(query, order, p, cursor);
  if (error) throw new Error(`library recipes: ${error.code}`);
  const page = pageOf(data ?? [], order, p.q !== "");

  // Per-serving numbers and pictures come from each recipe's saved meal.
  const summaries = new Map(
    (
      await listRecipes(
        userId,
        page.rows.map((r) => r.id),
      )
    ).map((r) => [r.recipe_id, r]),
  );
  const shown = page.rows.flatMap((r) => {
    const s = summaries.get(r.id);
    return s ? [s] : [];
  });
  const urls = await pictureUrls(shown.map((s) => s.picture));
  return {
    next: page.next,
    rows: shown.map((s, i) => ({
      kind: "recipe",
      id: s.recipe_id,
      title: s.title,
      source_url: s.source_url,
      servings: s.servings,
      per_serving: s.per_serving,
      picture: urls[i],
    })),
  };
}

async function foodsPage(
  userId: string,
  p: LibraryParams,
  cursor: string | null,
): Promise<LibraryPage> {
  const supabase = await createClient();
  const order = p.sort === "recent" ? RECENT_UPDATED : BY_NAME;
  let query = supabase
    .from("foods")
    .select(
      "id, provider, provider_id, name, brand, serving_size, serving_unit, calories, protein_g, raw, updated_at",
    )
    .eq("user_id", userId);
  if (p.q) {
    const pattern = pgrstQuote(containsPattern(p.q));
    query = query.or(`name.ilike.${pattern},brand.ilike.${pattern}`);
  }
  const { data, error } = await paged(query, order, p, cursor);
  if (error) throw new Error(`library foods: ${error.code}`);
  const page = pageOf(data ?? [], order, p.q !== "");
  return {
    next: page.next,
    rows: page.rows.map((f) => {
      const raw = (f.raw ?? {}) as { kind?: unknown };
      return {
        kind: "food",
        id: f.id,
        name: f.name,
        brand: f.brand,
        provider: f.provider,
        provider_id: f.provider_id,
        url: f.provider === "usda" ? usdaUrl(f.provider_id) : null,
        entryKind: typeof raw.kind === "string" ? raw.kind : null,
        basis: basisText(
          f.serving_size === null ? null : Number(f.serving_size),
          f.serving_unit,
        ),
        calories: Number(f.calories),
        protein_g: Number(f.protein_g),
        measure: householdMeasure(f.raw),
      };
    }),
  };
}

/** Saved meals scanned for label items. */
const LABEL_SCAN = 1000;

async function labelsPage(
  userId: string,
  p: LibraryParams,
  cursor: string | null,
): Promise<LibraryPage> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("saved_meals")
    .select("id, name, items, use_count, last_used_at")
    .eq("user_id", userId)
    .is("superseded_by", null)
    .eq("archived", false)
    // jsonb containment: an array of objects needs JSON, not an array literal.
    .filter("items", "cs", JSON.stringify([{ label: {} }]))
    .order("last_used_at", { ascending: false, nullsFirst: false })
    .limit(LABEL_SCAN);
  if (error) throw new Error(`library labels: ${error.code}`);
  const all = filterLabelFoods(labelFoods(data ?? []), p.q, p.sort);
  if (p.q)
    return {
      rows: all.slice(0, SEARCH_LIMIT).map((f) => ({ kind: "label", ...f })),
      next: null,
    };
  // Built in memory, so the cursor is an offset.
  const start = Math.max(0, Number(cursor) || 0);
  const end = start + PAGE_SIZE;
  return {
    rows: all.slice(start, end).map((f) => ({ kind: "label", ...f })),
    next: end < all.length ? String(end) : null,
  };
}

// ---------------------------------------------------------------------------
// One saved meal, with its older versions

export type SavedMealVersion = {
  id: string;
  version: number;
  calories: number;
  protein_g: number;
  items: MealItem[];
  created_at: string;
};

export type SavedMealDetail = SavedMealVersion & {
  name: string;
  nickname: string | null;
  use_count: number;
  last_used_at: string | null;
  recipeId: string | null;
  picture: string | null;
  /** True when a newer version replaced this one. */
  superseded: boolean;
  older: SavedMealVersion[];
};

const versionOf = (r: {
  id: string;
  version: number;
  calories: number;
  protein_g: number;
  items: unknown;
  created_at: string;
}): SavedMealVersion => ({
  id: r.id,
  version: r.version,
  calories: Number(r.calories),
  protein_g: Number(r.protein_g),
  items: itemsOf(r.items),
  created_at: r.created_at,
});

/** Versions kept for one meal (older ones are walked one step at a time). */
const MAX_VERSIONS = 20;

export async function savedMealDetail(
  userId: string,
  id: string,
): Promise<SavedMealDetail | null> {
  const supabase = await createClient();
  const columns =
    "id, name, nickname, version, items, calories, protein_g, use_count, last_used_at, created_at, recipe_id, superseded_by, photo_path, recipes(image_url)";
  const { data: meal } = await supabase
    .from("saved_meals")
    .select(columns)
    .eq("user_id", userId)
    .eq("id", id)
    .maybeSingle();
  if (!meal) return null;

  const older: SavedMealVersion[] = [];
  let current = meal.id;
  for (let i = 0; i < MAX_VERSIONS; i++) {
    const { data: prev } = await supabase
      .from("saved_meals")
      .select("id, version, items, calories, protein_g, created_at")
      .eq("user_id", userId)
      .eq("superseded_by", current)
      .order("version", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!prev) break;
    older.push(versionOf(prev));
    current = prev.id;
  }

  const [picture] = await pictureUrls([sourceOfRow(meal)]);
  return {
    ...versionOf(meal),
    name: meal.name,
    nickname: meal.nickname,
    use_count: meal.use_count,
    last_used_at: meal.last_used_at,
    recipeId: meal.recipe_id,
    picture,
    superseded: meal.superseded_by !== null,
    older,
  };
}
