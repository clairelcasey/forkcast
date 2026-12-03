import { Suspense } from "react";
import type { Metadata } from "next";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { safeConsentReturn } from "@/lib/connector/consent-path";
import { demoLoginConfigured } from "@/server/demo";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

type LoginSearchParams = Promise<{ deleted?: string; next?: string }>;

export default function LoginPage({
  searchParams,
}: {
  searchParams: LoginSearchParams;
}) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-10">
      <Card>
        <CardHeader>
          <CardTitle className="text-2xl">Forkcast</CardTitle>
          <CardDescription>
            Sign in with your email and password.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Suspense fallback={null}>
            <DeletedNote searchParams={searchParams} />
          </Suspense>
          <LoginForm demo={demoLoginConfigured()} />
        </CardContent>
      </Card>
    </main>
  );
}

// After "Delete my account" (src/app/account/actions.ts), or on the way to the
// claude.ai connector's consent page.
async function DeletedNote({
  searchParams,
}: {
  searchParams: LoginSearchParams;
}) {
  const { deleted, next } = await searchParams;
  if (safeConsentReturn(next)) {
    return (
      <p role="status" className="rounded-md bg-muted px-3 py-2 text-sm">
        Sign in to connect Forkcast to Claude.
      </p>
    );
  }
  if (deleted !== "1") return null;
  return (
    <p role="status" className="rounded-md bg-muted px-3 py-2 text-sm">
      Your account and all its data were deleted.
    </p>
  );
}
