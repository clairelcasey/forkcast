import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronLeft, ExternalLink } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { getRecipe, viewOf } from "@/server/recipes";
import { pictureSource } from "@/lib/meals/picture";
import { pictureUrls } from "@/server/meal-pictures";
import { isDemoUser } from "@/server/demo";
import { MealPicture } from "@/components/meal-picture";
import { PictureControl } from "../../meals/picture-control";
import { ServingsForm } from "../servings-form";
import { TrimSection } from "../trim-section";
import { contributors, lighterOptions } from "@/lib/recipes/levers";
import { cookingLines } from "@/lib/recipes/cooking";
import type { StoredIngredient } from "@/lib/recipes/recipe";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { missingMeasures } from "@/server/recipe-measures";
import { usesUsUnits } from "@/lib/recipes/units";
import { CookingView } from "../cooking-view";

export const metadata: Metadata = { title: "Recipe" };

export default function RecipePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <Suspense
        fallback={<div className="h-72 animate-pulse rounded-xl bg-muted" />}
      >
        <Recipe params={params} />
      </Suspense>
    </main>
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Reads cookies, so it renders inside <Suspense>.
async function Recipe({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!UUID.test(id)) notFound();
  const recipe = await getRecipe(user.id, id);
  if (!recipe) notFound();
  const v = viewOf(recipe);
  const source = pictureSource({
    photoPath: recipe.photo_path,
    recipeImageUrl: recipe.image_url,
  });
  const [picture] = await pictureUrls([source]);
  const demo = await isDemoUser(user.id);

  return (
    <>
      <header className="flex items-start gap-2">
        <Link
          href="/recipes"
          aria-label="Back to recipes"
          className="-ml-2 flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent"
        >
          <ChevronLeft className="size-5" />
        </Link>
        <div className="flex min-w-0 flex-col gap-1 pt-2">
          <h1 className="text-xl font-semibold">{v.title}</h1>
          {v.source_url ? (
            <a
              href={v.source_url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1 text-sm text-muted-foreground underline-offset-4 hover:underline"
            >
              <span className="truncate">
                View original · {new URL(v.source_url).hostname}
              </span>
              <ExternalLink className="size-3.5 shrink-0" aria-hidden />
              <span className="sr-only">(opens the recipe)</span>
            </a>
          ) : null}
        </div>
      </header>

      {picture ? <MealPicture src={picture} size="hero" /> : null}
      {recipe.saved_meal_id && !demo ? (
        <div className="-mt-3">
          <PictureControl
            savedMealId={recipe.saved_meal_id}
            mealName={v.title}
            hasPicture={picture !== null}
            hasUpload={recipe.photo_path !== null}
          />
        </div>
      ) : null}

      <Card>
        <CardContent className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-sm text-muted-foreground">Per serving</p>
              <p className="text-2xl font-semibold tabular-nums">
                {v.per_serving.calories}
                <span className="text-base font-normal"> kcal</span>
              </p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Protein</p>
              <p className="text-2xl font-semibold tabular-nums">
                {v.per_serving.protein_g}
                <span className="text-base font-normal">g</span>
              </p>
            </div>
          </div>
          {v.yield_text ? (
            <p className="text-sm text-muted-foreground">
              Recipe says: {v.yield_text}
            </p>
          ) : null}
          <ServingsForm id={recipe.id} servings={v.servings} />
          <Link
            href={`/?log=${encodeURIComponent(v.title)}`}
            className={buttonVariants({ className: "h-11" })}
          >
            Log a serving
          </Link>
        </CardContent>
      </Card>

      <Suspense
        fallback={<div className="h-64 animate-pulse rounded-xl bg-muted" />}
      >
        <Cooking
          userId={user.id}
          recipeId={recipe.id}
          ingredients={recipe.ingredients}
          steps={recipe.steps}
          sourceUrl={v.source_url}
          servings={recipe.servings}
          wholeCalories={v.whole_recipe.calories}
        />
      </Suspense>

      {v.notes ? (
        <section aria-labelledby="notes" className="flex flex-col gap-2">
          <h2 id="notes" className="font-medium">
            Notes
          </h2>
          <p className="text-sm whitespace-pre-line">{v.notes}</p>
        </section>
      ) : null}

      <TrimSection
        recipeId={recipe.id}
        contributors={contributors(recipe.ingredients, recipe.servings)}
        options={lighterOptions(recipe.ingredients, recipe.servings)}
      />
    </>
  );
}

/**
 * Ingredients and steps in the user's units (#74). Its own Suspense
 * boundary: older recipes look their household measures up in USDA first.
 */
async function Cooking({
  userId,
  recipeId,
  ingredients,
  steps,
  sourceUrl,
  servings,
  wholeCalories,
}: {
  userId: string;
  recipeId: string;
  ingredients: StoredIngredient[];
  steps: string[];
  sourceUrl: string | null;
  servings: number;
  wholeCalories: number;
}) {
  const supabase = await createClient();
  const [{ data: profile }, fetched] = await Promise.all([
    supabase
      .from("profiles")
      .select("recipe_units")
      .eq("user_id", userId)
      .maybeSingle(),
    missingMeasures(ingredients),
  ]);
  const lines = cookingLines(ingredients, fetched);
  return (
    <CookingView
      recipeId={recipeId}
      lines={lines}
      steps={steps}
      sourceUrl={sourceUrl}
      bareDegreesAreF={usesUsUnits(lines.map((l) => l.text))}
      servings={servings}
      wholeCalories={wholeCalories}
      initialUnits={
        profile?.recipe_units === "original" ? "original" : "metric"
      }
    />
  );
}
