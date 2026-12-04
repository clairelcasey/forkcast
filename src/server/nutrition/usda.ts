import { z } from "zod";
import type { ExtraNutrientKey, ExtraNutrients } from "@/lib/meals/nutrients";
import {
  NutritionSearchError,
  type FoodDetail,
  type FoodEntry,
  type FoodPortion,
  type NutritionProvider,
  type SearchOptions,
} from "./types";

// USDA FoodData Central: https://fdc.nal.usda.gov/api-guide
// Search results give nutrients per 100 g (per 100 ml for some branded
// drinks), including branded foods.
const SEARCH_URL = "https://api.nal.usda.gov/fdc/v1/foods/search";
// Lookup by id (full format: nutrients nested, plus household portions).
const FOODS_URL = "https://api.nal.usda.gov/fdc/v1/foods";
/** The API's limit for one lookup. */
export const MAX_IDS_PER_LOOKUP = 20;
const TIMEOUT_MS = 8000;

// Generic foods (whole ingredients) and branded/packaged foods are searched
// separately: branded results would otherwise crowd out the basics.
const GENERIC_TYPES = ["Foundation", "SR Legacy"];
const BRANDED_TYPES = ["Branded"];

const NUTRIENT = {
  energy: 1008, // kcal
  energyAtwaterSpecific: 2048, // kcal; newer Foundation foods use these
  energyAtwaterGeneral: 2047, // kcal
  protein: 1003,
  fat: 1004,
  carbs: 1005,
  fiber: 1079,
  sugars: 2000, // "Total Sugars"
  sugarsFoundation: 1063, // "Sugars, Total" in Foundation foods
  addedSugars: 1235,
  sodium: 1093, // mg
  satFat: 1258,
} as const;

const nutrientSchema = z.object({
  nutrientId: z.number(),
  unitName: z.string(),
  value: z.number().optional(),
});

const foodSchema = z.object({
  fdcId: z.number(),
  description: z.string(),
  dataType: z.string(),
  brandOwner: z.string().optional(),
  brandName: z.string().optional(),
  servingSize: z.number().optional(),
  servingSizeUnit: z.string().optional(),
  householdServingFullText: z.string().optional(),
  foodNutrients: z.array(nutrientSchema),
});

const searchResponseSchema = z.object({
  foods: z.array(z.unknown()),
});

export type UsdaFood = z.infer<typeof foodSchema>;

function unitOf(raw: string | undefined): "g" | "ml" | null {
  const u = raw?.trim().toLowerCase();
  if (u === "g" || u === "grm") return "g";
  if (u === "ml" || u === "mlt") return "ml";
  return null;
}

/** "CHOCOLATE SEA SALT BAR" → "Chocolate sea salt bar"; mixed case is kept. */
function tidyName(name: string): string {
  const trimmed = name.trim().replace(/\s+/g, " ");
  if (trimmed !== trimmed.toUpperCase()) return trimmed;
  const lower = trimmed.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/** Some branded entries carry the literal text "None" as their serving label. */
function servingLabel(raw: string | undefined): string | null {
  const label = raw?.trim();
  return label && label.toLowerCase() !== "none" ? label : null;
}

function tidyBrand(food: UsdaFood): string | null {
  const brand = (food.brandName ?? food.brandOwner)?.trim();
  return brand ? tidyName(brand) : null;
}

/**
 * Turns one USDA search result into a FoodEntry, or null when it lacks the
 * energy or protein needed to log it.
 */
export function normalizeUsdaFood(raw: unknown): FoodEntry | null {
  const parsed = foodSchema.safeParse(raw);
  if (!parsed.success) return null;
  const food = parsed.data;

  const value = (id: number, unit: string) => {
    const n = food.foodNutrients.find(
      (x) => x.nutrientId === id && x.unitName.toUpperCase() === unit,
    );
    return n?.value ?? null;
  };

  const calories =
    value(NUTRIENT.energy, "KCAL") ??
    value(NUTRIENT.energyAtwaterSpecific, "KCAL") ??
    value(NUTRIENT.energyAtwaterGeneral, "KCAL");
  const protein = value(NUTRIENT.protein, "G");
  if (calories === null || protein === null) return null;

  const servingUnit = unitOf(food.servingSizeUnit);
  const isBranded = food.dataType === "Branded";
  const serving =
    isBranded && food.servingSize && servingUnit
      ? {
          // Stored as float32 upstream: 31.2 arrives as 31.200000762939453.
          amount: Math.round(food.servingSize * 10) / 10,
          unit: servingUnit,
          label: servingLabel(food.householdServingFullText),
        }
      : null;

  const extras: [ExtraNutrientKey, number | null][] = [
    ["sat_fat_g", value(NUTRIENT.satFat, "G")],
    ["fiber_g", value(NUTRIENT.fiber, "G")],
    [
      "sugars_g",
      value(NUTRIENT.sugars, "G") ?? value(NUTRIENT.sugarsFoundation, "G"),
    ],
    ["added_sugars_g", value(NUTRIENT.addedSugars, "G")],
    ["sodium_mg", value(NUTRIENT.sodium, "MG")],
  ];
  const nutrients: ExtraNutrients = Object.fromEntries(
    extras.filter(([, v]) => v !== null && v >= 0),
  );

  return {
    provider: "usda",
    providerId: String(food.fdcId),
    name: tidyName(food.description),
    brand: isBranded ? tidyBrand(food) : null,
    // Branded liquids are reported per 100 ml; everything else per 100 g.
    basis: { amount: 100, unit: serving?.unit ?? "g" },
    calories,
    protein_g: protein,
    carbs_g: value(NUTRIENT.carbs, "G"),
    fat_g: value(NUTRIENT.fat, "G"),
    ...(Object.keys(nutrients).length ? { nutrients } : {}),
    serving,
    kind: food.dataType,
  };
}

export function normalizeUsdaSearch(body: unknown): FoodEntry[] {
  const parsed = searchResponseSchema.safeParse(body);
  if (!parsed.success) {
    throw new NutritionSearchError("Unexpected USDA search response");
  }
  return parsed.data.foods
    .map(normalizeUsdaFood)
    .filter((f): f is FoodEntry => f !== null);
}

const detailSchema = z.object({
  fdcId: z.number(),
  foodNutrients: z.array(
    z.object({
      nutrient: z.object({ id: z.number(), unitName: z.string() }).optional(),
      amount: z.number().optional(),
    }),
  ),
  foodPortions: z
    .array(
      z.object({
        amount: z.number().nullish(),
        modifier: z.string().nullish(),
        portionDescription: z.string().nullish(),
        gramWeight: z.number().nullish(),
        measureUnit: z.object({ name: z.string().nullish() }).nullish(),
      }),
    )
    .optional(),
});

/** Units that carry no meaning in a label ("RACC" is a reference amount). */
const SILENT_UNITS = new Set(["undetermined", "racc", ""]);

function portionLabel(p: {
  amount?: number | null;
  modifier?: string | null;
  portionDescription?: string | null;
  measureUnit?: { name?: string | null } | null;
}): string {
  const unit = p.measureUnit?.name?.trim() ?? "";
  const words = [
    SILENT_UNITS.has(unit.toLowerCase()) ? "" : unit,
    p.modifier?.trim() || p.portionDescription?.trim() || "",
  ]
    .filter(Boolean)
    .join(" ");
  const amount =
    p.amount && p.amount > 0 ? Math.round(p.amount * 100) / 100 : 1;
  if (!words)
    return unit.toLowerCase() === "racc"
      ? "1 reference serving"
      : `${amount} serving`;
  return `${amount} ${words}`;
}

/**
 * Turns one USDA lookup result (full format) into a FoodDetail: the same
 * numbers as a search result, plus household portions. Null when it lacks
 * energy or protein.
 */
export function normalizeUsdaDetail(raw: unknown): FoodDetail | null {
  const parsed = detailSchema.safeParse(raw);
  if (!parsed.success) return null;
  // The search format keeps nutrient ids and amounts at the top level.
  const entry = normalizeUsdaFood({
    ...(raw as object),
    foodNutrients: parsed.data.foodNutrients.flatMap((n) =>
      n.nutrient && n.amount !== undefined
        ? [
            {
              nutrientId: n.nutrient.id,
              unitName: n.nutrient.unitName,
              value: n.amount,
            },
          ]
        : [],
    ),
  });
  if (!entry) return null;
  const portions: FoodPortion[] = (parsed.data.foodPortions ?? []).flatMap(
    (p) =>
      p.gramWeight && p.gramWeight > 0
        ? [
            {
              label: portionLabel(p),
              grams: Math.round(p.gramWeight * 10) / 10,
            },
          ]
        : [],
  );
  return { ...entry, portions };
}

export function createUsdaProvider(
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
): NutritionProvider {
  async function searchTypes(
    query: string,
    dataType: string[],
    limit: number,
    signal?: AbortSignal,
  ) {
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    const response = await fetchImpl(SEARCH_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        // Header rather than ?api_key= so the key stays out of URLs and logs.
        "X-Api-Key": apiKey,
      },
      body: JSON.stringify({ query, dataType, pageSize: limit }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      cache: "no-store",
    }).catch((err: unknown) => {
      throw new NutritionSearchError(
        `USDA search failed: ${(err as Error).name}`,
      );
    });
    if (!response.ok) {
      throw new NutritionSearchError(
        `USDA search returned ${response.status}`,
        response.status,
      );
    }
    return normalizeUsdaSearch(await response.json());
  }

  async function getFoods(
    ids: string[],
    { signal }: SearchOptions = {},
  ): Promise<FoodDetail[]> {
    const fdcIds = [...new Set(ids)]
      .filter((id) => /^\d{1,10}$/.test(id))
      .slice(0, MAX_IDS_PER_LOOKUP)
      .map(Number);
    if (fdcIds.length === 0) return [];
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    const response = await fetchImpl(FOODS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Api-Key": apiKey },
      body: JSON.stringify({ fdcIds }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      cache: "no-store",
    }).catch((err: unknown) => {
      throw new NutritionSearchError(
        `USDA lookup failed: ${(err as Error).name}`,
      );
    });
    // USDA answers 404 when none of the ids exist.
    if (response.status === 404) return [];
    if (!response.ok) {
      throw new NutritionSearchError(
        `USDA lookup returned ${response.status}`,
        response.status,
      );
    }
    const body: unknown = await response.json();
    if (!Array.isArray(body)) {
      throw new NutritionSearchError("Unexpected USDA lookup response");
    }
    return body
      .map(normalizeUsdaDetail)
      .filter((f): f is FoodDetail => f !== null);
  }

  return {
    id: "usda",
    getFoods,
    async search(query, { limit = 5, signal }: SearchOptions = {}) {
      const q = query.trim();
      if (!q) return [];
      const [generic, branded] = await Promise.all([
        searchTypes(q, GENERIC_TYPES, limit, signal),
        searchTypes(q, BRANDED_TYPES, limit, signal),
      ]);
      return [...generic, ...branded];
    },
  };
}
