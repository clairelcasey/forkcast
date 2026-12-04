import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { MealPicture } from "@/components/meal-picture";
import { getCurrentUser } from "@/lib/supabase/server";
import { isDemoUser } from "@/server/demo";
import { savedMealsWithPictures } from "@/server/meal-pictures";
import { PictureControl } from "./picture-control";

export const metadata: Metadata = { title: "Saved meals" };

// Saved meals and their pictures (issue #31): what shows on the "Log again"
// chips, the type-ahead and the meal list.
export default function SavedMealsPage() {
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
        <h1 className="text-xl font-semibold">Saved meals</h1>
      </header>
      <Suspense
        fallback={<div className="h-40 animate-pulse rounded-xl bg-muted" />}
      >
        <SavedMealList />
      </Suspense>
    </main>
  );
}

// Reads cookies, so it renders inside <Suspense>.
async function SavedMealList() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const [meals, demo] = await Promise.all([
    savedMealsWithPictures(user.id),
    isDemoUser(user.id),
  ]);
  if (meals.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No saved meals yet. Meals you log are saved here for next time.
      </p>
    );
  }
  return (
    <>
      <p className="-mt-3 text-sm text-muted-foreground">
        {demo
          ? "The demo account can't add pictures."
          : "Add a photo or a screenshot from your cooking app. Recipes saved from Claude use the recipe's picture."}
      </p>
      <ul className="divide-y rounded-xl border" aria-label="Saved meals">
        {meals.map((m) => (
          <li key={m.id} className="flex items-center gap-3 px-4 py-3">
            {m.picture ? (
              <MealPicture src={m.picture} size="lg" />
            ) : (
              <span aria-hidden className="size-16 shrink-0 rounded-lg bg-muted" />
            )}
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="truncate font-medium">
                {m.recipeId ? (
                  <Link
                    href={`/recipes/${m.recipeId}`}
                    className="underline-offset-4 hover:underline"
                  >
                    {m.name}
                  </Link>
                ) : (
                  m.name
                )}
              </span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {Math.round(m.calories)} kcal · {Math.round(m.protein_g)}g
                protein
                {m.nickname ? ` · "${m.nickname}"` : null}
              </span>
              {demo ? null : (
                <PictureControl
                  savedMealId={m.id}
                  mealName={m.name}
                  hasPicture={m.picture !== null}
                  hasUpload={m.hasUpload}
                />
              )}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
