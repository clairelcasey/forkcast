import { describe, expect, it } from "vitest";
import type { FoodPortion } from "@/server/nutrition/types";
import {
  convertLengths,
  convertStep,
  convertStepAmounts,
  convertTemperatures,
  displayLine,
  fahrenheitToCelsius,
  formatKitchenNumber,
  gramsPerUnit,
  inchesToCm,
  lineText,
  parseLine,
  parseNumber,
  roundForScale,
  usesUsUnits,
  type DisplayOptions,
} from "./units";

// Made-up, USDA-shaped household measures (rule 8).
const OIL: FoodPortion[] = [{ label: "1 tbsp", grams: 13.5 }];
const FLOUR: FoodPortion[] = [{ label: "1 cup", grams: 125 }];
const BUTTER: FoodPortion[] = [
  { label: "1 tbsp", grams: 14.2 },
  { label: "1 stick", grams: 113 },
];
const SUGAR: FoodPortion[] = [
  { label: "1 cup, packed", grams: 220 },
  { label: "1 cup, unpacked", grams: 145 },
];
const SODA: FoodPortion[] = [{ label: "1 tsp", grams: 4.6 }];
const OREGANO: FoodPortion[] = [{ label: "1 tbsp", grams: 2.7 }];

const metric: DisplayOptions = { preference: "metric" };
const show = (line: string, options: Partial<DisplayOptions> = {}) =>
  lineText(displayLine(line, { ...metric, ...options }));

describe("parseNumber", () => {
  it.each([
    ["1", 1],
    ["1.5", 1.5],
    ["1,5", 1.5],
    ["½", 0.5],
    ["1 ½", 1.5],
    ["1½", 1.5],
    ["1 1/2", 1.5],
    ["1-1/2", 1.5],
    ["3/4", 0.75],
    ["12/3", 4],
  ])("%s → %d", (token, value) => {
    expect(parseNumber(token)).toBeCloseTo(value);
  });

  it("refuses what isn't a number", () => {
    expect(parseNumber("a")).toBeNull();
    expect(parseNumber("1/0")).toBeNull();
    expect(parseNumber("1 cup")).toBeNull();
  });
});

describe("parseLine", () => {
  it("reads measured lines", () => {
    expect(parseLine("1 ½ cups all-purpose flour")).toEqual({
      kind: "measured",
      qty: { min: 1.5, max: 1.5 },
      unit: "cup",
      rest: "all-purpose flour",
    });
    expect(parseLine("2–3 tbsp butter")).toMatchObject({
      qty: { min: 2, max: 3 },
      unit: "tbsp",
    });
    expect(parseLine("2 to 3 Tablespoons butter")).toMatchObject({
      qty: { min: 2, max: 3 },
      unit: "tbsp",
    });
    expect(parseLine("4 fl. oz. cream")).toMatchObject({
      unit: "fl oz",
      rest: "cream",
    });
    expect(parseLine("8 oz cheddar")).toMatchObject({ unit: "oz" });
    expect(parseLine("a pinch of salt")).toMatchObject({
      kind: "measured",
      qty: { min: 1, max: 1 },
      unit: "pinch",
      rest: "salt",
    });
  });

  it("reads packages", () => {
    expect(parseLine("1 (14-oz) can diced tomatoes")).toEqual({
      kind: "package",
      qty: { min: 1, max: 1 },
      size: { amount: 14, unit: "oz" },
      container: "can",
      rest: "diced tomatoes",
    });
    expect(parseLine("2 (15.5-ounce) cans chickpeas")).toMatchObject({
      kind: "package",
      qty: { min: 2, max: 2 },
      size: { amount: 15.5, unit: "oz" },
      container: "cans",
    });
  });

  it("keeps counts as counts and words as words", () => {
    expect(parseLine("2 large eggs")).toEqual({
      kind: "count",
      qty: { min: 2, max: 2 },
      rest: "large eggs",
    });
    expect(parseLine("1 garlic clove")).toMatchObject({ kind: "count" });
    expect(parseLine("1 large onion")).toMatchObject({ kind: "count" });
    expect(parseLine("Salt and pepper")).toEqual({
      kind: "text",
      rest: "Salt and pepper",
    });
  });
});

describe("gramsPerUnit", () => {
  it("uses the entry's own measure", () => {
    expect(gramsPerUnit("tbsp", OIL)).toBeCloseTo(13.5);
  });

  it("carries a measure across volume units", () => {
    expect(gramsPerUnit("tbsp", FLOUR)).toBeCloseTo(125 / 16, 1);
  });

  it("ignores measures that aren't volumes", () => {
    expect(gramsPerUnit("cup", [{ label: "1 stick", grams: 113 }])).toBeNull();
    expect(gramsPerUnit("tbsp", BUTTER)).toBeCloseTo(14.2);
  });

  it("lets the line pick between measures that disagree", () => {
    expect(gramsPerUnit("cup", SUGAR, "packed brown sugar")).toBeCloseTo(220);
    expect(gramsPerUnit("cup", SUGAR, "brown sugar")).toBeNull();
  });

  it("never guesses without a measure", () => {
    expect(gramsPerUnit("cup", [])).toBeNull();
    expect(gramsPerUnit("pinch", OIL)).toBeNull();
  });

  it("weights need no measure", () => {
    expect(gramsPerUnit("lb", [])).toBeCloseTo(453.592);
  });
});

describe("rounding", () => {
  it.each([
    [0.3, 1],
    [27.4, 27],
    [99.4, 99],
    [187.5, 190],
    [453.6, 455],
  ])("roundForScale(%d) = %d", (x, y) => {
    expect(roundForScale(x)).toBe(y);
  });

  it.each([
    [1, "1"],
    [0.5, "½"],
    [1.5, "1 ½"],
    [1 / 3, "⅓"],
    [2.25, "2 ¼"],
    [0.125, "⅛"],
    [2.4, "2.4"],
    [2.99, "3"],
  ])("formatKitchenNumber(%d) = %s", (x, s) => {
    expect(formatKitchenNumber(x)).toBe(s);
  });
});

describe("displayLine", () => {
  it("shows grams first when the entry has a measure", () => {
    expect(show("2 tbsp olive oil", { portions: OIL })).toBe(
      "27 g (2 tbsp) olive oil",
    );
    expect(show("1 ½ cups all-purpose flour", { portions: FLOUR })).toBe(
      "190 g (1 ½ cups) all-purpose flour",
    );
    expect(show("2 tbsp flour", { portions: FLOUR })).toBe(
      "16 g (2 tbsp) flour",
    );
  });

  it("converts both ends of a range", () => {
    expect(show("2–3 tbsp butter", { portions: BUTTER })).toBe(
      "28–43 g (2–3 tbsp) butter",
    );
  });

  it("keeps volumes as ml without a measure", () => {
    expect(show("1 cup milk")).toBe("235 ml (1 cup) milk");
    expect(show("1 cup brown sugar", { portions: SUGAR })).toBe(
      "235 ml (1 cup) brown sugar",
    );
    expect(show("1 cup packed brown sugar", { portions: SUGAR })).toBe(
      "220 g (1 cup) packed brown sugar",
    );
  });

  it("can show volumes in ml even with a measure", () => {
    expect(show("1 cup flour", { portions: FLOUR, volumesAs: "ml" })).toBe(
      "235 ml (1 cup) flour",
    );
  });

  it("converts weights", () => {
    expect(show("1 lb chicken thighs")).toBe("455 g (1 lb) chicken thighs");
    expect(show("8 oz cheddar")).toBe("225 g (8 oz) cheddar");
    expect(show("3 lb potatoes")).toBe("1.35 kg (3 lb) potatoes");
  });

  it("leaves metric lines as written", () => {
    expect(show("200 g pasta")).toBe("200 g pasta");
    expect(show("2 kg potatoes")).toBe("2 kg potatoes");
    expect(show("250 ml stock")).toBe("250 ml stock");
    expect(show("200 g pasta", { preference: "original" })).toBe("200 g pasta");
  });

  it("keeps counts and lines without amounts", () => {
    expect(show("2 large eggs")).toBe("2 large eggs");
    expect(show("Salt and pepper")).toBe("Salt and pepper");
    expect(show("a pinch of salt")).toBe("1 pinch salt");
  });

  it("keeps spoonfuls below scale precision on the spoon", () => {
    expect(show("½ tsp baking soda")).toBe("½ tsp baking soda");
    expect(show("½ tsp baking soda", { portions: SODA })).toBe(
      "½ tsp (2.3 g) baking soda",
    );
    expect(show("1 tbsp dried oregano", { portions: OREGANO })).toBe(
      "1 tbsp (2.7 g) dried oregano",
    );
  });

  it("shows packages as count × size", () => {
    expect(show("1 (14-oz) can diced tomatoes")).toBe(
      "1 × 397 g can (14 oz) diced tomatoes",
    );
    expect(
      show("1 (14-oz) can diced tomatoes", { preference: "original" }),
    ).toBe("1 × 14 oz can (397 g) diced tomatoes");
    expect(show("1 (400 g) tin tomatoes")).toBe("1 × 400 g tin tomatoes");
  });

  it("shows the original first with the original preference", () => {
    expect(
      show("2 tbsp olive oil", { preference: "original", portions: OIL }),
    ).toBe("2 tbsp (27 g) olive oil");
    expect(show("1 cup milk", { preference: "original" })).toBe(
      "1 cup (235 ml) milk",
    );
  });

  it("scales by batch", () => {
    expect(show("1 ½ cups flour", { portions: FLOUR, factor: 2 })).toBe(
      "375 g (3 cups) flour",
    );
    expect(show("3 eggs", { factor: 0.5 })).toBe("1 ½ eggs");
    expect(show("1 (14-oz) can tomatoes", { factor: 2 })).toBe(
      "2 × 397 g can (14 oz) tomatoes",
    );
    expect(show("1 cup milk", { factor: 0.5, preference: "original" })).toBe(
      "½ cup (120 ml) milk",
    );
  });
});

describe("temperatures", () => {
  it.each([
    [400, 200],
    [350, 180],
    [375, 190],
    [425, 220],
    [325, 160],
    [165, 74],
    [240, 116],
  ])("%d °F → %d °C", (f, c) => {
    expect(fahrenheitToCelsius(f)).toBe(c);
  });

  it("converts marked °F", () => {
    const metricStep = { preference: "metric" as const };
    expect(convertTemperatures("Heat oven to 400°F.", metricStep)).toBe(
      "Heat oven to 200 °C (400 °F).",
    );
    expect(convertTemperatures("Heat to 350 degrees F", metricStep)).toBe(
      "Heat to 180 °C (350 °F)",
    );
    expect(
      convertTemperatures("Heat oven to 400°F.", { preference: "original" }),
    ).toBe("Heat oven to 400 °F (200 °C).");
  });

  it("reads bare degrees as °F only when told to", () => {
    const step = "Heat oven to 425 degrees.";
    expect(convertTemperatures(step, { preference: "metric" })).toBe(step);
    expect(
      convertTemperatures(step, {
        preference: "metric",
        bareDegreesAreF: true,
      }),
    ).toBe("Heat oven to 220 °C (425 °F).");
  });

  it("leaves °C alone", () => {
    const options = { preference: "metric" as const, bareDegreesAreF: true };
    expect(convertTemperatures("Heat oven to 200°C.", options)).toBe(
      "Heat oven to 200°C.",
    );
    expect(convertTemperatures("Heat to 180 degrees C.", options)).toBe(
      "Heat to 180 degrees C.",
    );
  });
});

describe("lengths", () => {
  it.each([
    [0.25, 0.5],
    [0.5, 1.5],
    [1, 2.5],
    [9, 23],
    [13, 33],
  ])("%d in → %d cm", (inches, cm) => {
    expect(inchesToCm(inches)).toBe(cm);
  });

  it("converts pan sizes and pieces", () => {
    const options = { preference: "metric" as const };
    expect(convertLengths("a 9-by-13-inch baking dish", options)).toBe(
      "a 23 x 33 cm (9-by-13-inch) baking dish",
    );
    expect(convertLengths("a 9 x 13 inch pan", options)).toBe(
      "a 23 x 33 cm (9 x 13 inch) pan",
    );
    expect(convertLengths("a 10-inch skillet", options)).toBe(
      "a 25 cm (10-inch) skillet",
    );
    expect(convertLengths("cut into 1/2-inch pieces", options)).toBe(
      "cut into 1.5 cm (1/2-inch) pieces",
    );
    expect(
      convertLengths("a 10-inch skillet", { preference: "original" }),
    ).toBe("a 10-inch (25 cm) skillet");
  });

  it("leaves other words alone", () => {
    const options = { preference: "metric" as const };
    expect(convertLengths("Stir in 2 eggs", options)).toBe("Stir in 2 eggs");
  });
});

describe("convertStep and usesUsUnits", () => {
  it("converts temperature and pan in one step", () => {
    expect(
      convertStep("Bake in a 9-inch pan at 350°F for 30 minutes.", {
        preference: "metric",
      }),
    ).toBe("Bake in a 23 cm (9-inch) pan at 180 °C (350 °F) for 30 minutes.");
  });

  it("detects US units", () => {
    expect(usesUsUnits(["2 cups flour", "1 egg"])).toBe(true);
    expect(usesUsUnits(["1 (14-oz) can tomatoes"])).toBe(true);
    expect(usesUsUnits(["200 g flour", "a pinch of salt", "2 eggs"])).toBe(
      false,
    );
  });
});

describe("amounts in steps", () => {
  const ingredients = [
    { text: "4 tbsp unsalted butter", portions: BUTTER },
    { text: "1 ½ cups all-purpose flour", portions: FLOUR },
    { text: "1 cup brown sugar", portions: SUGAR },
  ];
  const metricStep = { preference: "metric" as const, ingredients };

  it("converts amounts using the ingredient they mention", () => {
    expect(
      convertStepAmounts("Whisk in 2 tablespoons of the butter.", metricStep),
    ).toBe("Whisk in 28 g (2 tbsp) of the butter.");
    expect(convertStepAmounts("Add ½ cup flour and stir.", metricStep)).toBe(
      "Add 63 g (½ cup) flour and stir.",
    );
  });

  it("keeps volumes in ml without a matching ingredient", () => {
    expect(convertStepAmounts("Add 1 cup water.", metricStep)).toBe(
      "Add 235 ml (1 cup) water.",
    );
    expect(convertStepAmounts("Add 1 cup sugar.", metricStep)).toBe(
      "Add 235 ml (1 cup) sugar.",
    );
  });

  it("converts weights and ranges, and scales with the batch", () => {
    expect(convertStepAmounts("Add 8 oz pasta.", metricStep)).toBe(
      "Add 225 g (8 oz) pasta.",
    );
    expect(
      convertStepAmounts("Add 2 to 3 tablespoons butter.", {
        ...metricStep,
        factor: 2,
      }),
    ).toBe("Add 57–85 g (4–6 tbsp) butter.");
    expect(
      convertStepAmounts("Add 2 tablespoons butter.", {
        ...metricStep,
        preference: "original",
      }),
    ).toBe("Add 2 tbsp (28 g) butter.");
  });

  it("leaves times, counts and temperatures alone", () => {
    const step = "Bake 25 to 30 minutes with 2 large eggs at 350 degrees.";
    expect(convertStepAmounts(step, metricStep)).toBe(step);
  });

  it("converts a whole step", () => {
    expect(
      convertStep(
        "Melt 2 tbsp butter in a 10-inch skillet, then bake at 400°F.",
        metricStep,
      ),
    ).toBe(
      "Melt 28 g (2 tbsp) butter in a 25 cm (10-inch) skillet, then bake at 200 °C (400 °F).",
    );
  });
});
