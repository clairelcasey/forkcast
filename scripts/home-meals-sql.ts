// Turns a reviewed JSON list of home recipes into a private SQL file that
// adds them as saved meals for one account (issue #47).
//
//   pnpm home-meals:sql <meals.json> <email> <out.sql>
//
// The JSON and SQL hold personal data: keep both outside the repo (e.g. a
// scratch directory). Prints a review table per meal. Refuses to write SQL
// while any ingredient is unmatched. Format: src/lib/recipes/home-meals.ts.

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  buildHomeMeal,
  homeMealsFileSchema,
  homeMealsSql,
  reviewTable,
  type BuiltMeal,
} from "@/lib/recipes/home-meals";

function main() {
  const [input, email, output] = process.argv.slice(2);
  if (!input || !email || !output) {
    console.error("Usage: pnpm home-meals:sql <meals.json> <email> <out.sql>");
    process.exit(1);
  }
  const repo = resolve(import.meta.dirname, "..");
  if (resolve(output).startsWith(repo + "/")) {
    console.error("Write the SQL outside the repo: it holds personal data.");
    process.exit(1);
  }

  const parsed = homeMealsFileSchema.safeParse(
    JSON.parse(readFileSync(input, "utf8")),
  );
  if (!parsed.success) {
    console.error(parsed.error.message);
    process.exit(1);
  }

  const built: BuiltMeal[] = [];
  let problems = 0;
  for (const meal of parsed.data.meals) {
    const result = buildHomeMeal(meal);
    if (!result.ok) {
      problems++;
      console.log(`### ${result.name}: needs confirming`);
      for (const p of result.problems) console.log(`- ${p}`);
      console.log();
      continue;
    }
    built.push(result.meal);
    console.log(reviewTable(meal, result.meal), "\n");
  }

  if (problems > 0) {
    console.error(`${problems} meal(s) need confirming. No SQL written.`);
    process.exit(1);
  }
  writeFileSync(output, homeMealsSql(email, built));
  console.log(`Wrote ${built.length} meal(s) to ${output}`);
}

main();
