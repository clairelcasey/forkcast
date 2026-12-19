import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { addDays } from "@/lib/meals/days";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { localDate } from "@/lib/targets/targets";
import { getSkinPatterns, skinLogs } from "@/server/skin";
import { PatternsCard } from "./patterns-card";
import { SkinForm } from "./skin-form";
import { SkinList } from "./skin-list";

export const metadata: Metadata = { title: "Skin log" };

/** How many days of entries the page lists. */
const LIST_DAYS = 30;

// Pimples, breakouts and notes, and foods more common before flare-ups.
export default function SkinPage() {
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
        <h1 className="text-xl font-semibold">Skin log</h1>
      </header>
      <Suspense
        fallback={<div className="h-72 animate-pulse rounded-xl bg-muted" />}
      >
        <Skin />
      </Suspense>
    </main>
  );
}

// Reads cookies, so it renders inside <Suspense>.
async function Skin() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const supabase = await createClient();
  const { data: profile } = await supabase
    .from("profiles")
    .select("timezone")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!profile) redirect("/");

  const today = localDate(new Date(), profile.timezone);
  const [entries, patterns] = await Promise.all([
    skinLogs(user.id, { from: addDays(today, -(LIST_DAYS - 1)), to: today }),
    getSkinPatterns(user.id, today),
  ]);
  return (
    <>
      <SkinForm today={today} />
      <SkinList entries={entries} today={today} days={LIST_DAYS} />
      <PatternsCard patterns={patterns} />
    </>
  );
}
