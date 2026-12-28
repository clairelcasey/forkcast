import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getCurrentUser } from "@/lib/supabase/server";
import { isDemoUser } from "@/server/demo";
import { SignOutButton } from "../sign-out-button";
import { DeleteAccount } from "./delete-account";
import { FiberGoalForm } from "./fiber-goal-form";
import { ProteinTargetForm } from "./protein-target-form";
import { FillOlderMeals } from "./fill-older-meals";
import { createClient } from "@/lib/supabase/server";
import { DEFAULT_FIBER_TARGET_G } from "@/lib/meals/fiber";
import { fromProfile } from "@/lib/targets/protein";
import { localDate } from "@/lib/targets/targets";
import { localClock } from "@/lib/time/time-zone";
import { misdatedMeals } from "@/server/time-zone";
import { TimeZoneCard } from "../time-zone/time-zone-card";

export const metadata: Metadata = { title: "Account" };

export default function AccountPage() {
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
        <h1 className="text-xl font-semibold">Account</h1>
      </header>
      <Suspense
        fallback={<div className="h-40 animate-pulse rounded-xl bg-muted" />}
      >
        <AccountDetails />
      </Suspense>
    </main>
  );
}

// Reads cookies, so it renders inside <Suspense>.
async function AccountDetails() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const demo = await isDemoUser(user.id);
  const supabase = await createClient();
  const { data: profile } = await supabase
    .from("profiles")
    .select(
      "fiber_target_g, timezone, timezone_auto, protein_rest_g, protein_strength_g, protein_run_g, protein_long_run_g",
    )
    .eq("user_id", user.id)
    .maybeSingle();

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Signed in</CardTitle>
          <p className="text-sm break-all text-muted-foreground">
            {demo ? "Demo account" : user.email}
          </p>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <Link
            href="/review"
            className="flex h-11 items-center justify-between rounded-md border px-4 text-sm hover:bg-accent"
          >
            Weekly review <span aria-hidden>›</span>
          </Link>
          <Link
            href="/stats"
            className="flex h-11 items-center justify-between rounded-md border px-4 text-sm hover:bg-accent"
          >
            AI stats <span aria-hidden>›</span>
          </Link>
          <Link
            href="/skin"
            className="flex h-11 items-center justify-between rounded-md border px-4 text-sm hover:bg-accent"
          >
            Skin log <span aria-hidden>›</span>
          </Link>
          <div className="self-start">
            <SignOutButton />
          </div>
        </CardContent>
      </Card>

      {profile ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Protein target</CardTitle>
            <p className="text-sm text-muted-foreground">
              Set by the day&apos;s training, or the same every day.
            </p>
          </CardHeader>
          <CardContent>
            <ProteinTargetForm targets={fromProfile(profile)} />
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Fiber goal</CardTitle>
          <p className="text-sm text-muted-foreground">
            The same every day. {DEFAULT_FIBER_TARGET_G}g is a common goal.
          </p>
        </CardHeader>
        <CardContent>
          <FiberGoalForm
            target={profile?.fiber_target_g ?? DEFAULT_FIBER_TARGET_G}
          />
          {demo ? null : <FillOlderMeals />}
        </CardContent>
      </Card>

      {profile && !demo ? (
        <TimeZoneCard
          timeZone={profile.timezone}
          follow={profile.timezone_auto}
          localTime={localClock(new Date(), profile.timezone)}
          today={localDate(new Date(), profile.timezone)}
          misdated={(await misdatedMeals(user.id, profile.timezone)).map(
            (m) => ({
              id: m.id,
              name: m.name,
              from: m.from,
              to: m.to,
              time: localClock(new Date(m.at), profile.timezone),
            }),
          )}
        />
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Delete account</CardTitle>
        </CardHeader>
        <CardContent>
          {demo ? (
            <p className="text-sm text-muted-foreground">
              The demo account can&apos;t be deleted. Its data is made up and
              resets on each visit.
            </p>
          ) : (
            <DeleteAccount />
          )}
        </CardContent>
      </Card>
    </>
  );
}
