import { describe, expect, it } from "vitest";
import type { MealItem } from "@/lib/meals/item-schema";
import {
  basisText,
  containsPattern,
  decodeCursor,
  encodeCursor,
  filterLabelFoods,
  householdMeasure,
  itemSource,
  keysetFilter,
  labelFoods,
  libraryHref,
  libraryParams,
  pgrstQuote,
  sourceText,
} from "./library";

const ID = "6f1c2b3a-1d2e-4f50-8a9b-0c1d2e3f4a5b";

describe("libraryParams", () => {
  it("defaults to meals, most recent first", () => {
    expect(libraryParams({})).toEqual({ tab: "meals", sort: "recent", q: "" });
  });

  it("falls back to the tab's default for a sort it doesn't offer", () => {
    expect(libraryParams({ tab: "recipes", sort: "used" })).toEqual({
      tab: "recipes",
      sort: "name",
      q: "",
    });
  });

  it("ignores unknown tabs and trims and caps the search", () => {
    const p = libraryParams({ tab: "nope", q: `  ${"a".repeat(100)} ` });
    expect(p.tab).toBe("meals");
    expect(p.q).toHaveLength(80);
  });

  it("takes the first of repeated params", () => {
    expect(libraryParams({ tab: ["foods", "meals"] }).tab).toBe("foods");
  });
});

describe("libraryHref", () => {
  it("leaves defaults out", () => {
    expect(libraryHref({})).toBe("/library");
    expect(libraryHref({ tab: "meals", sort: "recent" })).toBe("/library");
  });

  it("keeps tab, sort and search", () => {
    expect(libraryHref({ tab: "labels", sort: "name", q: "oat milk" })).toBe(
      "/library?tab=labels&sort=name&q=oat+milk",
    );
  });
});

describe("cursors", () => {
  it("round-trips", () => {
    for (const v of ["Mac & cheese, (big)", 12, null]) {
      const c = { v, id: ID };
      expect(decodeCursor(encodeCursor(c))).toEqual(c);
    }
  });

  it("refuses junk", () => {
    expect(decodeCursor(null)).toBeNull();
    expect(decodeCursor("not base64 json")).toBeNull();
    expect(
      decodeCursor(Buffer.from('{"v":1,"id":"x"}').toString("base64url")),
    ).toBeNull();
  });
});

describe("keysetFilter", () => {
  it("ascending by name", () => {
    expect(
      keysetFilter(
        { column: "name", ascending: true, nullable: false },
        { v: 'Bowl, "big"', id: ID },
      ),
    ).toBe(
      `name.gt."Bowl, \\"big\\"",and(name.eq."Bowl, \\"big\\"",id.gt."${ID}")`,
    );
  });

  it("descending and nullable keeps the null rows after", () => {
    expect(
      keysetFilter(
        { column: "last_used_at", ascending: false, nullable: true },
        { v: "2026-12-01T10:00:00+00:00", id: ID },
      ),
    ).toBe(
      `last_used_at.lt."2026-12-01T10:00:00+00:00",and(last_used_at.eq."2026-12-01T10:00:00+00:00",id.gt."${ID}"),last_used_at.is.null`,
    );
  });

  it("within the null rows, goes by id", () => {
    expect(
      keysetFilter(
        { column: "last_used_at", ascending: false, nullable: true },
        { v: null, id: ID },
      ),
    ).toBe(`and(last_used_at.is.null,id.gt."${ID}")`);
  });

  it("numbers go unquoted", () => {
    expect(pgrstQuote(3)).toBe("3");
    expect(pgrstQuote("a\\b")).toBe('"a\\\\b"');
  });
});

describe("containsPattern", () => {
  it("escapes ilike wildcards", () => {
    expect(containsPattern("50%_off")).toBe("%50\\%\\_off%");
  });
});

const item = (over: Partial<MealItem>): MealItem => ({
  name: "Protein bar",
  quantity: "1 bar",
  calories: 200,
  protein_g: 20,
  portion: 1,
  confidence: null,
  ...over,
});

describe("itemSource", () => {
  it("USDA entries link to the entry", () => {
    const s = itemSource(
      item({
        food: {
          provider: "usda",
          providerId: "171705",
          name: "Rice, cooked",
          brand: null,
          basis: { amount: 100, unit: "g" },
          calories: 130,
          protein_g: 2.7,
          carbs_g: 28,
          fat_g: 0.3,
          serving: null,
          kind: "SR Legacy",
        },
      }),
    );
    expect(s).toMatchObject({ kind: "usda", id: "171705" });
    expect(s.kind === "usda" && s.url).toBe(
      "https://fdc.nal.usda.gov/food-details/171705/nutrients",
    );
    expect(sourceText(s)).toBe("USDA 171705");
  });

  it("label items say so, with their link", () => {
    const s = itemSource(
      item({
        label: { kind: "published", source_url: "https://example.com/n" },
      }),
    );
    expect(s).toEqual({
      kind: "label",
      label: "published",
      url: "https://example.com/n",
    });
    expect(sourceText(s)).toBe("Published numbers");
  });

  it("anything else was entered by hand", () => {
    expect(sourceText(itemSource(item({})))).toBe("Entered by hand");
  });
});

describe("labelFoods", () => {
  const bar = item({ label: { kind: "package", source_url: null } });
  const rows = [
    {
      id: "m1",
      name: "Bar and coffee",
      items: [bar, item({ name: "Coffee", calories: 5, protein_g: 0 })],
      use_count: 3,
      last_used_at: "2026-12-01T08:00:00Z",
    },
    {
      id: "m2",
      name: "Bar",
      items: [bar, { name: "" }],
      use_count: 2,
      last_used_at: "2026-12-03T08:00:00Z",
    },
    {
      id: "m3",
      name: "Oat milk latte",
      items: [
        item({
          name: "Oat milk",
          quantity: "1 cup",
          calories: 120,
          protein_g: 3,
          label: { kind: "package", source_url: null },
        }),
      ],
      use_count: 9,
      last_used_at: null,
    },
  ];

  it("one row per distinct label item, with the meals that use it", () => {
    const foods = labelFoods(rows);
    expect(foods).toHaveLength(2);
    const b = foods.find((f) => f.name === "Protein bar")!;
    expect(b.meals.map((m) => m.id)).toEqual(["m1", "m2"]);
    expect(b.use_count).toBe(5);
    expect(b.last_used_at).toBe("2026-12-03T08:00:00Z");
  });

  it("different printed numbers are different rows", () => {
    const other = { ...rows[1], items: [{ ...bar, calories: 210 }] };
    expect(labelFoods([rows[0], other])).toHaveLength(2);
  });

  it("filters and sorts", () => {
    const foods = labelFoods(rows);
    expect(filterLabelFoods(foods, "", "used").map((f) => f.name)).toEqual([
      "Oat milk",
      "Protein bar",
    ]);
    expect(filterLabelFoods(foods, "", "recent").map((f) => f.name)).toEqual([
      "Protein bar",
      "Oat milk",
    ]);
    expect(filterLabelFoods(foods, "OAT", "name").map((f) => f.name)).toEqual([
      "Oat milk",
    ]);
  });
});

describe("food text", () => {
  it("basis", () => {
    expect(basisText(100, "g")).toBe("per 100 g");
    expect(basisText(null, "g")).toBe("");
  });

  it("household measure", () => {
    expect(
      householdMeasure({
        kind: "Branded",
        serving: { amount: 52, unit: "g", label: "1 bar" },
      }),
    ).toBe("1 bar (52 g)");
    expect(householdMeasure({ serving: null })).toBeNull();
    expect(householdMeasure(null)).toBeNull();
  });
});
