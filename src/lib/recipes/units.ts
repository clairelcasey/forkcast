// Recipe units (issue #74): parse an ingredient line's amount and show it in
// the user's preferred units, e.g. "40 g (3 tbsp)". Plain code, never Claude.
//
// Volume → weight only ever uses the line's own USDA household measures
// (e.g. "1 tbsp = 14.2 g"). Without one, a volume stays a volume (in ml):
// no invented densities (rule 5 spirit). Fixed conversions (oz, lb, cups,
// spoons, °F, inches) are exact.

import type { FoodPortion } from "@/server/nutrition/types";

export type UnitPreference = "metric" | "original";

// ---------------------------------------------------------------------------
// Units

type VolumeUnit =
  "tsp" | "tbsp" | "cup" | "fl oz" | "pint" | "quart" | "gallon" | "ml" | "l";
type WeightUnit = "oz" | "lb" | "g" | "kg";
type TinyUnit = "pinch" | "dash";
export type Unit = VolumeUnit | WeightUnit | TinyUnit;

/** ml per unit (US customary). */
const ML: Record<VolumeUnit, number> = {
  tsp: 4.92892,
  tbsp: 14.7868,
  cup: 236.588,
  "fl oz": 29.5735,
  pint: 473.176,
  quart: 946.353,
  gallon: 3785.41,
  ml: 1,
  l: 1000,
};

/** g per unit. */
const G: Record<WeightUnit, number> = {
  oz: 28.3495,
  lb: 453.592,
  g: 1,
  kg: 1000,
};

const isVolume = (u: Unit): u is VolumeUnit => u in ML;
const isWeight = (u: Unit): u is WeightUnit => u in G;
const isMetric = (u: Unit) =>
  u === "g" || u === "kg" || u === "ml" || u === "l";

/** Spellings → unit. Longest first so "fl oz" wins over "oz". */
const ALIASES: [string, Unit][] = (
  [
    ["fluid ounces", "fl oz"],
    ["fluid ounce", "fl oz"],
    ["fl. oz.", "fl oz"],
    ["fl. oz", "fl oz"],
    ["fl oz", "fl oz"],
    ["teaspoons", "tsp"],
    ["teaspoon", "tsp"],
    ["tsps", "tsp"],
    ["tsp.", "tsp"],
    ["tsp", "tsp"],
    ["tablespoons", "tbsp"],
    ["tablespoon", "tbsp"],
    ["tbsps", "tbsp"],
    ["tbsp.", "tbsp"],
    ["tbsp", "tbsp"],
    ["tbs.", "tbsp"],
    ["tbs", "tbsp"],
    ["cups", "cup"],
    ["cup", "cup"],
    ["pints", "pint"],
    ["pint", "pint"],
    ["pt.", "pint"],
    ["quarts", "quart"],
    ["quart", "quart"],
    ["qt.", "quart"],
    ["qt", "quart"],
    ["gallons", "gallon"],
    ["gallon", "gallon"],
    ["millilitres", "ml"],
    ["milliliters", "ml"],
    ["millilitre", "ml"],
    ["milliliter", "ml"],
    ["ml", "ml"],
    ["litres", "l"],
    ["liters", "l"],
    ["litre", "l"],
    ["liter", "l"],
    ["l", "l"],
    ["ounces", "oz"],
    ["ounce", "oz"],
    ["oz.", "oz"],
    ["oz", "oz"],
    ["pounds", "lb"],
    ["pound", "lb"],
    ["lbs.", "lb"],
    ["lbs", "lb"],
    ["lb.", "lb"],
    ["lb", "lb"],
    ["kilograms", "kg"],
    ["kilogram", "kg"],
    ["kg", "kg"],
    ["grams", "g"],
    ["gram", "g"],
    ["g", "g"],
    ["pinches", "pinch"],
    ["pinch", "pinch"],
    ["dashes", "dash"],
    ["dash", "dash"],
  ] as [string, Unit][]
).sort((a, b) => b[0].length - a[0].length);

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A unit at the start of `text`, followed by a word boundary. */
function readUnit(text: string): { unit: Unit; length: number } | null {
  for (const [alias, unit] of ALIASES) {
    const m = new RegExp(`^${escape(alias)}(?![a-z])`, "i").exec(text);
    if (m) return { unit, length: m[0].length };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Numbers: "1", "1.5", "½", "1 ½", "1½", "1 1/2", "1-1/2", "2–3", "2 to 3"

const VULGAR: Record<string, number> = {
  "¼": 1 / 4,
  "½": 1 / 2,
  "¾": 3 / 4,
  "⅓": 1 / 3,
  "⅔": 2 / 3,
  "⅛": 1 / 8,
  "⅜": 3 / 8,
  "⅝": 5 / 8,
  "⅞": 7 / 8,
  "⅕": 1 / 5,
  "⅙": 1 / 6,
};
const VULGAR_CLASS = Object.keys(VULGAR).join("");

// One number: mixed ("1 1/2", "1-1/2", "1 ½", "1½"), fraction, vulgar, decimal.
const NUMBER = `(?:\\d+(?:[ -]|\\u2009)\\d+\\/\\d+|\\d+\\s*[${VULGAR_CLASS}]|\\d+\\/\\d+|[${VULGAR_CLASS}]|\\d+(?:[.,]\\d+)?)`;
const NUMBER_RE = new RegExp(`^${NUMBER}$`);
const RANGE_RE = new RegExp(
  `^(${NUMBER})(?:\\s*(?:-|–|—|to)\\s*(${NUMBER}))?`,
  "i",
);

/** Parses one number token; null when it isn't one. */
export function parseNumber(token: string): number | null {
  const t = token.trim();
  if (!NUMBER_RE.test(t)) return null;
  const mixed = /^(\d+)(?:[ -]| )(\d+)\/(\d+)$/.exec(t);
  if (mixed) {
    const d = Number(mixed[3]);
    return d === 0 ? null : Number(mixed[1]) + Number(mixed[2]) / d;
  }
  const mixedVulgar = new RegExp(`^(\\d+)\\s*([${VULGAR_CLASS}])$`).exec(t);
  if (mixedVulgar) return Number(mixedVulgar[1]) + VULGAR[mixedVulgar[2]];
  const frac = /^(\d+)\/(\d+)$/.exec(t);
  if (frac) {
    const d = Number(frac[2]);
    return d === 0 ? null : Number(frac[1]) / d;
  }
  if (t in VULGAR) return VULGAR[t];
  return Number(t.replace(",", "."));
}

// ---------------------------------------------------------------------------
// Ingredient lines

export type Quantity = { min: number; max: number };

export type ParsedLine =
  /** "3 tbsp olive oil", "1 lb chicken", "2–3 cups flour". */
  | { kind: "measured"; qty: Quantity; unit: Unit; rest: string }
  /** "1 (14-oz) can tomatoes": count × a package size. */
  | {
      kind: "package";
      qty: Quantity;
      size: { amount: number; unit: Unit };
      container: string;
      rest: string;
    }
  /** "2 eggs", "3 cloves garlic", "1 large onion": counts stay counts. */
  | { kind: "count"; qty: Quantity; rest: string }
  /** "Salt and pepper": no amount. */
  | { kind: "text"; rest: string };

/** Reads the amount at the start of a recipe line. */
export function parseLine(line: string): ParsedLine {
  let text = line.trim();
  let qty: Quantity | null = null;

  const range = RANGE_RE.exec(text);
  if (range) {
    const min = parseNumber(range[1]);
    const max = range[2] ? parseNumber(range[2]) : min;
    if (min !== null && max !== null && min > 0 && max >= min) {
      qty = { min, max };
      text = text.slice(range[0].length).trimStart();
    }
  } else {
    // "a pinch of salt", "an 8-oz block"
    const article = /^an?\s+/i.exec(text);
    if (article && readUnit(text.slice(article[0].length))) {
      qty = { min: 1, max: 1 };
      text = text.slice(article[0].length);
    }
  }
  if (!qty) return { kind: "text", rest: line.trim() };

  // "1 (14-oz) can", "2 (15.5 ounce) cans"
  const pkg = new RegExp(
    `^\\(\\s*(${NUMBER})[\\s-]*([a-z. ]+?)\\s*\\)\\s*([a-z]+)\\b\\s*`,
    "i",
  ).exec(text);
  if (pkg) {
    const amount = parseNumber(pkg[1]);
    const unit = readUnit(pkg[2]);
    if (amount && unit && unit.length === pkg[2].length) {
      return {
        kind: "package",
        qty,
        size: { amount, unit: unit.unit },
        container: pkg[3],
        rest: text.slice(pkg[0].length).trim(),
      };
    }
  }

  const unit = readUnit(text);
  if (unit) {
    const rest = text
      .slice(unit.length)
      .replace(/^\s*(?:of\s+)?/i, "")
      .trim();
    return { kind: "measured", qty, unit: unit.unit, rest };
  }
  return { kind: "count", qty, rest: text.trim() };
}

// ---------------------------------------------------------------------------
// Household measures → grams per unit

const FOOD_WORDS = (s: string) =>
  s
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length > 2);

/**
 * Grams in one `unit` of this food, from its own USDA household measures.
 * Any volume measure works for any volume unit (a "1 cup = 120 g" entry
 * gives a tablespoon as 7.5 g). When measures disagree (packed vs sifted,
 * chopped vs whole), the line's own words pick one; still ambiguous → null.
 */
export function gramsPerUnit(
  unit: Unit,
  portions: readonly FoodPortion[],
  line = "",
): number | null {
  if (isWeight(unit)) return G[unit];
  if (!isVolume(unit)) return null;

  const candidates = portions.flatMap((p) => {
    const parsed = parseLine(p.label);
    if (parsed.kind !== "measured" || !isVolume(parsed.unit)) return [];
    const ml = parsed.qty.min * ML[parsed.unit];
    if (parsed.qty.min !== parsed.qty.max || ml <= 0 || p.grams <= 0) return [];
    return [{ gPerMl: p.grams / ml, words: FOOD_WORDS(parsed.rest) }];
  });
  if (candidates.length === 0) return null;

  const agree = (list: typeof candidates) => {
    const values = list.map((c) => c.gPerMl);
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    return hi / lo <= 1.1
      ? values.reduce((a, b) => a + b, 0) / values.length
      : null;
  };

  let gPerMl = agree(candidates);
  if (gPerMl === null) {
    const lineWords = new Set(FOOD_WORDS(line));
    const matching = candidates.filter((c) =>
      c.words.some((w) => lineWords.has(w)),
    );
    gPerMl = matching.length > 0 ? agree(matching) : null;
  }
  return gPerMl === null ? null : gPerMl * ML[unit];
}

// ---------------------------------------------------------------------------
// Rounding and formatting

/** Scale precision: 1 under 100, 5 from 100 (g or ml). */
export function roundForScale(x: number): number {
  if (x < 100) return Math.max(1, Math.round(x));
  return Math.round(x / 5) * 5;
}

const FRACTIONS: [number, string][] = [
  [1 / 8, "⅛"],
  [1 / 4, "¼"],
  [1 / 3, "⅓"],
  [1 / 2, "½"],
  [2 / 3, "⅔"],
  [3 / 4, "¾"],
];

/** Kitchen numbers: 1.5 → "1 ½", 0.333 → "⅓", 2.4 → "2.4". */
export function formatKitchenNumber(x: number): string {
  const whole = Math.floor(x + 1e-9);
  const part = x - whole;
  if (part < 0.03) return String(whole);
  if (part > 0.97) return String(whole + 1);
  const frac = FRACTIONS.find(([v]) => Math.abs(part - v) < 0.03);
  if (frac) return whole === 0 ? frac[1] : `${whole} ${frac[1]}`;
  return String(Math.round(x * 10) / 10);
}

const UNIT_LABEL: Record<Unit, [string, string]> = {
  tsp: ["tsp", "tsp"],
  tbsp: ["tbsp", "tbsp"],
  cup: ["cup", "cups"],
  "fl oz": ["fl oz", "fl oz"],
  pint: ["pint", "pints"],
  quart: ["quart", "quarts"],
  gallon: ["gallon", "gallons"],
  ml: ["ml", "ml"],
  l: ["l", "l"],
  oz: ["oz", "oz"],
  lb: ["lb", "lb"],
  g: ["g", "g"],
  kg: ["kg", "kg"],
  pinch: ["pinch", "pinches"],
  dash: ["dash", "dashes"],
};

const scaleQty = (q: Quantity, factor: number): Quantity => ({
  min: q.min * factor,
  max: q.max * factor,
});

function formatRange(q: Quantity, one: (x: number) => string): string {
  const a = one(q.min);
  const b = one(q.max);
  return a === b ? a : `${a}–${b}`;
}

function formatOriginal(q: Quantity, unit: Unit): string {
  const n = formatRange(q, formatKitchenNumber);
  const [singular, plural] = UNIT_LABEL[unit];
  return `${n} ${q.max > 1 ? plural : singular}`;
}

/** Metric amounts as weighed: "40 g", "1.2 kg"; ml likewise. */
function formatMetric(q: Quantity, unit: "g" | "ml"): string {
  if (q.min >= 1000) {
    const big = unit === "g" ? "kg" : "l";
    return `${formatRange(q, (x) => String(Math.round(x / 50) / 20))} ${big}`;
  }
  return `${formatRange(q, (x) => String(roundForScale(x)))} ${unit}`;
}

/** A metric line in its own unit, rounded: "200 g", "1.5 kg", "250 ml". */
function formatAsWritten(q: Quantity, unit: Unit): string {
  if (unit === "g" || unit === "ml") return formatMetric(q, unit);
  if (unit === "kg") return formatMetric(scaleQty(q, 1000), "g");
  if (unit === "l") return formatMetric(scaleQty(q, 1000), "ml");
  return formatOriginal(q, unit);
}

export type AmountDisplay = {
  /** Shown first, e.g. "40 g". */
  primary: string;
  /** Shown in parentheses, e.g. "3 tbsp"; null when there's nothing to add. */
  secondary: string | null;
};

export type LineDisplay = {
  /** Null for lines without an amount ("Salt and pepper"). */
  amount: AmountDisplay | null;
  /** The rest of the line, e.g. "olive oil". */
  rest: string;
};

export type DisplayOptions = {
  preference: UnitPreference;
  /** Batch scale: 2 for a double batch, 0.5 for half. Default 1. */
  factor?: number;
  /** The line's USDA household measures; none → volumes stay volumes. */
  portions?: readonly FoodPortion[];
  /** "ml" shows volumes in ml even when a measure gives grams. Default "g". */
  volumesAs?: "g" | "ml";
};

/** Amounts below this many grams go on the spoon, not the scale. */
export const BELOW_SCALE_G = 5;

/** How one ingredient line's amount reads, e.g. "40 g (3 tbsp)". */
export function displayLine(
  line: string,
  options: DisplayOptions,
): LineDisplay {
  const parsed = parseLine(line);
  const factor = options.factor ?? 1;
  if (parsed.kind === "text") return { amount: null, rest: parsed.rest };

  const qty = scaleQty(parsed.qty, factor);

  if (parsed.kind === "count") {
    return {
      amount: {
        primary: formatRange(qty, formatKitchenNumber),
        secondary: null,
      },
      rest: parsed.rest,
    };
  }

  if (parsed.kind === "package") {
    // A can stays a can; its size is shown in the preferred unit.
    const count = formatRange(qty, formatKitchenNumber);
    const { amount, unit } = parsed.size;
    const one = { min: amount, max: amount };
    const metricSize = isWeight(unit)
      ? `${Math.round(amount * G[unit])} g`
      : isVolume(unit)
        ? `${Math.round(amount * ML[unit])} ml`
        : formatOriginal(one, unit);
    const originalSize = isMetric(unit)
      ? metricSize
      : formatOriginal(one, unit);
    const [primarySize, secondarySize] =
      options.preference === "metric"
        ? [metricSize, originalSize]
        : [originalSize, metricSize];
    return {
      amount: {
        primary: `${count} × ${primarySize} ${parsed.container}`,
        secondary: primarySize === secondarySize ? null : secondarySize,
      },
      rest: parsed.rest,
    };
  }

  return {
    amount: measuredAmount(qty, parsed.unit, options, parsed.rest),
    rest: parsed.rest,
  };
}

/**
 * A measured amount in the preferred units. `words` (the ingredient's name)
 * picks between household measures that disagree.
 */
function measuredAmount(
  qty: Quantity,
  unit: Unit,
  options: DisplayOptions,
  words: string,
): AmountDisplay {
  const original = isMetric(unit)
    ? formatAsWritten(qty, unit)
    : formatOriginal(qty, unit);

  // Metric equivalent: weight for weights, grams from a measure for volumes,
  // else ml. Pinches and dashes have none.
  let metric: string | null = null;
  let grams: Quantity | null = null;
  if (isWeight(unit)) {
    grams = scaleQty(qty, G[unit]);
    metric = formatMetric(grams, "g");
  } else if (isVolume(unit)) {
    const perUnit = gramsPerUnit(unit, options.portions ?? [], words);
    if (perUnit !== null) grams = scaleQty(qty, perUnit);
    metric =
      grams && options.volumesAs !== "ml"
        ? formatMetric(grams, "g")
        : formatMetric(scaleQty(qty, ML[unit]), "ml");
  }

  if (isMetric(unit) || metric === null)
    return { primary: original, secondary: null };

  // Spoonfuls of salt or baking soda are below scale precision: keep the
  // spoon first and show grams only when a measure gives them.
  const tiny = unit === "tsp" || (grams !== null && grams.max < BELOW_SCALE_G);
  if (options.preference === "original" || tiny) {
    const secondary = tiny ? (grams ? formatTinyGrams(grams) : null) : metric;
    return { primary: original, secondary };
  }
  return { primary: metric, secondary: original };
}

/** Small weights with one decimal under 10 g: "2.8 g". */
function formatTinyGrams(q: Quantity): string {
  const one = (x: number) =>
    x < 10 ? String(Math.round(x * 10) / 10) : String(Math.round(x));
  return `${formatRange(q, one)} g`;
}

/** "40 g (3 tbsp) olive oil" as one string. */
export function lineText(display: LineDisplay): string {
  if (!display.amount) return display.rest;
  const { primary, secondary } = display.amount;
  const amount = secondary ? `${primary} (${secondary})` : primary;
  return display.rest ? `${amount} ${display.rest}` : amount;
}

// ---------------------------------------------------------------------------
// Temperatures and lengths in step text

/** °F → °C: oven settings (multiples of 25 from 250 °F) to the nearest 10. */
export function fahrenheitToCelsius(f: number): number {
  const c = ((f - 32) * 5) / 9;
  return f >= 250 && f % 25 === 0 ? Math.round(c / 10) * 10 : Math.round(c);
}

export type StepOptions = {
  preference: UnitPreference;
  /**
   * Read a bare "400 degrees" as °F. Set it for recipes written in US units;
   * otherwise only temperatures marked F are converted.
   */
  bareDegreesAreF?: boolean;
};

const TEMP_RE =
  /\b(\d{2,3})\s*(?:°\s*|º\s*|degrees?\s*)?(F|Fahrenheit)\b|\b(\d{2,3})\s*(?:°(?!\s*[CcFf])|º(?!\s*[CcFf])|degrees?\b(?!\s*(?:C|Celsius|centigrade|F|Fahrenheit)\b))/g;

/** "Heat oven to 400°F" → "Heat oven to 200 °C (400 °F)". */
export function convertTemperatures(
  text: string,
  options: StepOptions,
): string {
  return text.replace(TEMP_RE, (match, fMarked, _f, fBare) => {
    const value = fMarked ?? (options.bareDegreesAreF ? fBare : undefined);
    if (value === undefined) return match;
    const f = Number(value);
    const c = fahrenheitToCelsius(f);
    return options.preference === "metric"
      ? `${c} °C (${f} °F)`
      : `${f} °F (${c} °C)`;
  });
}

/** Inches → cm: whole cm from 3 cm, else to the nearest half. */
export function inchesToCm(inches: number): number {
  const cm = inches * 2.54;
  return cm >= 3 ? Math.round(cm) : Math.max(0.5, Math.round(cm * 2) / 2);
}

const INCH_NUMBER = `(?:\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+\\s*[${VULGAR_CLASS}]|[${VULGAR_CLASS}]|\\d+(?:\\.\\d+)?)`;
const LENGTH_RE = new RegExp(
  `(?<![\\d./])(${INCH_NUMBER})(?:\\s*(?:-by-|x|×|by)\\s*(${INCH_NUMBER}))?(?:\\s*(?:-by-|x|×|by)\\s*(${INCH_NUMBER}))?[\\s-]*(?:inch(?:es)?\\b|"|”)`,
  "gi",
);

/** "a 9-by-13-inch dish" → "a 23 x 33 cm (9-by-13-inch) dish". */
export function convertLengths(text: string, options: StepOptions): string {
  return text.replace(LENGTH_RE, (match, a, b, c) => {
    const values = [a, b, c]
      .filter((v): v is string => v !== undefined)
      .map((v) => parseNumber(v));
    if (values.some((v) => v === null)) return match;
    const cm = `${(values as number[]).map((v) => String(inchesToCm(v))).join(" x ")} cm`;
    return options.preference === "metric"
      ? `${cm} (${match})`
      : `${match} (${cm})`;
  });
}

// ---------------------------------------------------------------------------
// Ingredient amounts in step text

/** The recipe's ingredient lines, for amounts mentioned in steps. */
export type StepIngredient = {
  text: string;
  portions: readonly FoodPortion[];
};

const UNIT_ALTERNATION = ALIASES.filter(
  ([, unit]) => unit !== "pinch" && unit !== "dash",
)
  .map(([alias]) => escape(alias))
  .join("|");

const STEP_AMOUNT_RE = new RegExp(
  `(?<![\\w./])(${NUMBER})(?:\\s*(?:-|–|—|to)\\s*(${NUMBER}))?\\s*(${UNIT_ALTERNATION})(?![a-z])`,
  "gi",
);

/**
 * The ingredient a step amount is about: the line sharing the most words
 * with the text that follows it ("2 tablespoons of the butter"). None when
 * nothing matches, so a volume then stays a volume.
 */
function ingredientAfter(
  following: string,
  ingredients: readonly StepIngredient[],
): StepIngredient | null {
  const words = new Set(FOOD_WORDS(following).slice(0, 5));
  let best: StepIngredient | null = null;
  let bestScore = 0;
  for (const ing of ingredients) {
    const parsed = parseLine(ing.text);
    const score = FOOD_WORDS(parsed.rest).filter((w) => words.has(w)).length;
    if (score > bestScore) {
      best = ing;
      bestScore = score;
    }
  }
  return best;
}

export type StepAmountOptions = StepOptions & {
  /** Batch scale; amounts in steps scale like the ingredients. */
  factor?: number;
  ingredients?: readonly StepIngredient[];
  volumesAs?: "g" | "ml";
};

/** "Whisk in 2 tablespoons butter" → "Whisk in 28 g (2 tbsp) butter". */
export function convertStepAmounts(
  text: string,
  options: StepAmountOptions,
): string {
  return text.replace(
    STEP_AMOUNT_RE,
    (match, a: string, b: string | undefined, unitText: string, offset) => {
      const min = parseNumber(a);
      const max = b ? parseNumber(b) : min;
      const unit = readUnit(unitText);
      if (min === null || max === null || max < min || min <= 0 || !unit)
        return match;
      const following = text.slice(
        offset + match.length,
        offset + match.length + 60,
      );
      const ingredient = ingredientAfter(following, options.ingredients ?? []);
      const factor = options.factor ?? 1;
      const amount = measuredAmount(
        { min: min * factor, max: max * factor },
        unit.unit,
        {
          preference: options.preference,
          portions: ingredient?.portions ?? [],
          volumesAs: options.volumesAs,
        },
        following,
      );
      return amount.secondary
        ? `${amount.primary} (${amount.secondary})`
        : amount.primary;
    },
  );
}

/** Amounts, temperatures and pan sizes in one step, converted. */
export function convertStep(text: string, options: StepAmountOptions): string {
  return convertLengths(
    convertTemperatures(convertStepAmounts(text, options), options),
    options,
  );
}

/** True when lines use US units (cups, spoons, oz, lb), for bareDegreesAreF. */
export function usesUsUnits(lines: readonly string[]): boolean {
  return lines.some((line) => {
    const p = parseLine(line);
    const unit =
      p.kind === "measured"
        ? p.unit
        : p.kind === "package"
          ? p.size.unit
          : null;
    return (
      unit !== null && !isMetric(unit) && unit !== "pinch" && unit !== "dash"
    );
  });
}
