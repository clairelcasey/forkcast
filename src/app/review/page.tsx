import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { localDate } from "@/lib/targets/targets";
import { lastWeekReview } from "@/server/review";
import { weightSummary } from "@/server/weight";
import { WeeklyReviewCard } from "./weekly-review-card";

export const metadata: Metadata = { title: "Weekly review" };

// The Monday review, any day of the week (always the last full week).
export default function ReviewPage() {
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
        <h1 className="text-xl font-semibold">Weekly review</h1>
      </header>
      <Suspense
        fallback={<div className="h-72 animate-pulse rounded-xl bg-muted" />}
      >
        <Review />
      </Suspense>
    </main>
  );
}

// Reads cookies, so it renders inside <Suspense>.
async function Review() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const supabase = await createClient();
  const { data: profile } = await supabase
    .from("profiles")
    .select(
      "timezone, units, protein_rest_g, protein_strength_g, protein_run_g, protein_long_run_g, baseline_calories, rest_day_deficit, calorie_floor, long_run_distance_m, max_loss_lb_per_week, fiber_target_g",
    )
    .eq("user_id", user.id)
    .maybeSingle();
  if (!profile) redirect("/");

  const today = localDate(new Date(), profile.timezone);
  const weight = await weightSummary(
    user.id,
    today,
    Number(profile.max_loss_lb_per_week),
  );
  const review = await lastWeekReview(
    user.id,
    today,
    {
      ...profile,
      units: profile.units === "metric" ? "metric" : "imperial",
      long_run_distance_m: Number(profile.long_run_distance_m),
    },
    {
      estimatedBaseline: weight.maintenance,
      lossCorrection: weight.lossCorrection,
    },
    profile.fiber_target_g,
  );
  return <WeeklyReviewCard review={review} />;
}
