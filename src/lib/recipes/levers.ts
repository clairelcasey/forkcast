// Where to trim a recipe (issue #57): which lines add the most calories per
// serving, and what a smaller amount of one would change. Plain code, no AI;
// every "what if" is a full recompute from the stored entry (rule 5).
// Wording stays neutral (rule 7): "biggest contributors", "lighter option".

import {
  rescaleLine,
  servingMeal,
  type MatchedIngredient,
  type StoredIngredient,
} from "./recipe";

/** The amounts offered for a lighter option. */
export const LIGHTER_FACTORS = [0.5, 0.75] as const;
export type LighterFactor = (typeof LIGHTER_FACTORS)[number];

/** Lines listed as biggest contributors. */
export const TOP_CONTRIBUTORS = 5;
/** Lines that get lighter options. */
export const TOP_LEVERS = 3;

export type Contributor = {
  /** Index into the recipe's ingredients. */
  index: number;
  name: string;
  line: string;
  /** Per serving. */
  calories: number;
  protein_g: number;
  /** Share of the serving's calories, 0–100. */
  share: number;
  /** Protein per 100 kcal (how much protein the calories bring). */
  protein_per_100kcal: number;
};

export type LighterOption = {
  index: number;
  factor: LighterFactor;
  /** Change per serving (negative = less). */
  calories: number;
  protein_g: number;
  /** The serving after the change. */
  serving: { calories: number; protein_g: number };
};

const round1 = (x: number) => Math.round(x * 10) / 10;

const matched = (ingredients: StoredIngredient[]) =>
  ingredients
    .map((ing, index) => ({ ing, index }))
    .filter(
      (x): x is { ing: MatchedIngredient; index: number } =>
        x.ing.status === "matched",
    );

/** Lines ranked by calories per serving, largest first. */
export function contributors(
  ingredients: StoredIngredient[],
  servings: number,
): Contributor[] {
  const lines = matched(ingredients);
  const total = lines.reduce((t, { ing }) => t + ing.calories, 0);
  return lines
    .map(({ ing, index }) => {
      const calories = ing.calories / servings;
      return {
        index,
        name: ing.name,
        line: ing.line,
        calories: Math.round(calories),
        protein_g: round1(ing.protein_g / servings),
        share: total > 0 ? Math.round((ing.calories / total) * 100) : 0,
        protein_per_100kcal:
          ing.calories > 0 ? round1((ing.protein_g / ing.calories) * 100) : 0,
      };
    })
    .sort((a, b) => b.calories - a.calories || a.index - b.index)
    .slice(0, TOP_CONTRIBUTORS);
}

/** The recipe with one line's amount × factor. */
export function withLighterLine(
  ingredients: StoredIngredient[],
  index: number,
  factor: number,
): StoredIngredient[] | null {
  const ing = ingredients[index];
  if (!ing || ing.status !== "matched") return null;
  return ingredients.map((x, i) =>
    i === index ? rescaleLine(ing, factor) : x,
  );
}

/**
 * Lighter options for the biggest contributors that bring less protein per
 * calorie than the recipe as a whole (cheese, oil, rice), so cutting them
 * doesn't cost much protein. Protein carriers (chicken, tofu) get none.
 * Each change is a full recompute of the serving.
 */
export function lighterOptions(
  ingredients: StoredIngredient[],
  servings: number,
): LighterOption[] {
  const base = servingMeal(ingredients, servings);
  const recipeDensity =
    base.calories > 0 ? (base.protein_g / base.calories) * 100 : 0;
  const levers = contributors(ingredients, servings)
    .filter((c) => c.calories > 0 && c.protein_per_100kcal < recipeDensity)
    .slice(0, TOP_LEVERS);
  return levers.flatMap((c) =>
    LIGHTER_FACTORS.map((factor) => {
      const after = servingMeal(
        withLighterLine(ingredients, c.index, factor)!,
        servings,
      );
      return {
        index: c.index,
        factor,
        calories: after.calories - base.calories,
        protein_g: round1(after.protein_g - base.protein_g),
        serving: { calories: after.calories, protein_g: after.protein_g },
      };
    }),
  );
}

const FACTOR_WORDS: Record<LighterFactor, string> = {
  0.5: "Half",
  0.75: "Three-quarters",
};

export const factorLabel = (f: LighterFactor) => FACTOR_WORDS[f];

/** "Half the parmesan", "Three-quarters of the parmesan". */
export const lighterPhrase = (f: LighterFactor, name: string) =>
  `${FACTOR_WORDS[f]}${f === 0.5 ? "" : " of"} the ${name.toLowerCase()}`;

const signed = (x: number, unit: string) =>
  `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x)}${unit}`;

/** "Parmesan: 180 kcal a serving (22%), 16 g protein." + lighter options. */
export function leversText(
  tops: Contributor[],
  options: LighterOption[],
): string {
  if (tops.length === 0) return "";
  const lines = ["Biggest contributors (per serving):"];
  for (const c of tops) {
    lines.push(
      `- ${c.name}: ${c.calories} kcal (${c.share}%), ${c.protein_g} g protein`,
    );
    for (const o of options.filter((o) => o.index === c.index)) {
      lines.push(
        `  - ${lighterPhrase(o.factor, c.name)}: ${signed(o.calories, " kcal")}, ${signed(o.protein_g, " g protein")} → ${o.serving.calories} kcal a serving`,
      );
    }
  }
  return lines.join("\n");
}
