"use client";

import { Suspense, useActionState, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signIn, signInDemo, signUp, type LoginState } from "./actions";

type Mode = "sign-in" | "sign-up";

export function LoginForm({ demo = false }: { demo?: boolean }) {
  const [mode, setMode] = useState<Mode>("sign-in");
  // Remount on mode change so each form starts with a clean state.
  return (
    <div className="flex flex-col gap-6">
      <CredentialsForm key={mode} mode={mode} onSwitch={setMode} />
      {demo ? <DemoForm /> : null}
    </div>
  );
}

/** One tap into the demo account (made-up data), for interviews. */
function DemoForm() {
  const [state, action, pending] = useActionState<LoginState>(signInDemo, {});
  return (
    <form
      action={action}
      className="flex flex-col gap-2 border-t pt-6 text-center"
    >
      <Button type="submit" variant="outline" size="lg" disabled={pending}>
        {pending ? "Opening the demo…" : "Try the demo"}
      </Button>
      <p className="text-sm text-muted-foreground">
        Two weeks of made-up meals, runs and weigh-ins.
      </p>
      {state.error ? <FormMessage>{state.error}</FormMessage> : null}
    </form>
  );
}

function CredentialsForm({
  mode,
  onSwitch,
}: {
  mode: Mode;
  onSwitch: (mode: Mode) => void;
}) {
  const isSignUp = mode === "sign-up";
  const [state, action, pending] = useActionState<LoginState, FormData>(
    isSignUp ? signUp : signIn,
    {},
  );

  return (
    <form action={action} className="flex flex-col gap-3">
      <Suspense fallback={null}>
        <CarryLogLine />
      </Suspense>
      <Label htmlFor="email">Email</Label>
      <Input
        id="email"
        name="email"
        type="email"
        inputMode="email"
        // "username" lets iOS Passwords pair the email with the saved password.
        autoComplete="username"
        autoCapitalize="none"
        required
        placeholder="you@example.com"
      />
      <Label htmlFor="password">Password</Label>
      <Input
        id="password"
        name="password"
        type="password"
        autoComplete={isSignUp ? "new-password" : "current-password"}
        minLength={isSignUp ? 8 : undefined}
        required
      />
      {state.error ? <FormMessage>{state.error}</FormMessage> : null}
      {state.notice ? <FormMessage>{state.notice}</FormMessage> : null}
      <Button type="submit" size="lg" disabled={pending}>
        {pending
          ? isSignUp
            ? "Creating…"
            : "Signing in…"
          : isSignUp
            ? "Create account"
            : "Sign in"}
      </Button>
      <Button
        type="button"
        variant="ghost"
        onClick={() => onSwitch(isSignUp ? "sign-in" : "sign-up")}
      >
        {isSignUp ? "Have an account? Sign in" : "New here? Create an account"}
      </Button>
    </form>
  );
}

function FormMessage({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="text-sm text-muted-foreground">
      {children}
    </p>
  );
}

/**
 * Keeps a "Log in Forkcast" line (/?log=) or the connector's consent page
 * (?next=, checked again by the action) through sign-in.
 */
function CarryLogLine() {
  const params = useSearchParams();
  const log = params.get("log");
  const next = params.get("next");
  return (
    <>
      {log ? <input type="hidden" name="log" value={log} /> : null}
      {next ? <input type="hidden" name="next" value={next} /> : null}
    </>
  );
}
