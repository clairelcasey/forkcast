import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { getCurrentUser } from "@/lib/supabase/server";
import { homeMealCandidates, listRecipes } from "@/server/recipes";
import { AddRecipePages } from "./add-pages";
import { pictureUrls } from "@/server/meal-pictures";
import { MealPicture } from "@/components/meal-picture";

export const metadata: Metadata = { title: "Recipes" };

// Home recipes (issue #56). Added from a Claude chat through the connector;
// the app lists them and logs a serving.
export default function RecipesPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <header className="flex items-center gap-2">
        <Link
          href="/"
          aria-label="Back to today"
          className="-ml-2 flex size-11 items-center justify-center rounded-md text-muted-foreground hover:bg-accent"
        >
          <ChevronLeft className="size-5" />
        </Link>
        <h1 className="text-xl font-semibold">Recipes</h1>
      </header>
      <Suspense
        fallback={<div className="h-40 animate-pulse rounded-xl bg-muted" />}
      >
        <RecipeList />
      </Suspense>
    </main>
  );
}

// Reads cookies, so it renders inside <Suspense>.
async function RecipeList() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const [recipes, candidates] = await Promise.all([
    listRecipes(user.id),
    homeMealCandidates(user.id),
  ]);
  const pictures = await pictureUrls(recipes.map((r) => r.picture));
  const offer = candidates.length ? (
    <AddRecipePages names={candidates.map((c) => c.title)} />
  ) : null;
  if (recipes.length === 0) {
    return (
      <>
        {offer}
        <p className="text-sm text-muted-foreground">
          No recipes yet. Add one from a Claude chat with the Forkcast
          connector: share the link or a screenshot and ask Claude to save it.
        </p>
      </>
    );
  }
  return (
    <>
      {offer}
      <ul className="divide-y rounded-xl border" aria-label="Recipes">
        {recipes.map((r, i) => (
          <li key={r.recipe_id}>
            <Link
              href={`/recipes/${r.recipe_id}`}
              className="flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-accent"
            >
              {pictures[i] ? <MealPicture src={pictures[i]} size="md" /> : null}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium">{r.title}</span>
                <span className="text-sm text-muted-foreground tabular-nums">
                  {r.per_serving
                    ? `${r.per_serving.calories} kcal · ${r.per_serving.protein_g}g protein per serving`
                    : `${r.servings} servings`}
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
