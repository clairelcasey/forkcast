import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { consentPath, readAuthorizationId } from "@/lib/connector/consent-path";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { isDemoUser } from "@/server/demo";
import { ConsentForm } from "./consent-form";

export const metadata: Metadata = { title: "Connect to Claude" };

// The Supabase OAuth 2.1 server sends claude.ai's "Connect" here (the
// authorization path set in Supabase). Approving lets that client call
// /api/mcp as you, under RLS.
type ConsentSearchParams = Promise<{ authorization_id?: string | string[] }>;

export default function ConsentPage({
  searchParams,
}: {
  searchParams: ConsentSearchParams;
}) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-10">
      <Suspense
        fallback={<div className="h-72 animate-pulse rounded-xl bg-muted" />}
      >
        <Consent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

// Reads cookies, so it renders inside <Suspense>.
async function Consent({
  searchParams,
}: {
  searchParams: ConsentSearchParams;
}) {
  const id = readAuthorizationId((await searchParams).authorization_id);
  if (!id)
    return <Problem>This link is incomplete. Try again from Claude.</Problem>;

  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(consentPath(id))}`);

  const supabase = await createClient();
  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(id);
  if (error || !data) {
    return (
      <Problem>This request expired. Try connecting again from Claude.</Problem>
    );
  }
  // Already approved before: straight back to the client.
  if (!("authorization_id" in data)) redirect(data.redirect_url);

  const demo = await isDemoUser(user.id);
  const name = data.client.name || "An app";
  let returnsTo = data.redirect_uri;
  try {
    returnsTo = new URL(data.redirect_uri).host;
  } catch {}

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Connect {name} to Forkcast?</CardTitle>
        <p className="text-sm text-muted-foreground">
          Signed in as {demo ? "the demo account" : user.email}. You&apos;ll
          return to <span className="font-medium">{returnsTo}</span>.
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {demo ? (
          <p className="rounded-md bg-muted px-3 py-2 text-sm">
            The demo account can&apos;t connect to Claude.
          </p>
        ) : (
          <div className="flex flex-col gap-2 text-sm">
            <p>It will be able to:</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>See today&apos;s targets, day type and logged meals</li>
              <li>Log meals for you when you ask in a chat</li>
            </ul>
            <p className="text-muted-foreground">
              It can&apos;t see your workouts or Strava data. Nutrition numbers
              are worked out by Forkcast, not the chat.
            </p>
          </div>
        )}
        <ConsentForm authorizationId={id} canApprove={!demo} />
      </CardContent>
    </Card>
  );
}

function Problem({ children }: { children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Connect to Claude</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-sm text-muted-foreground">{children}</p>
      </CardContent>
    </Card>
  );
}
