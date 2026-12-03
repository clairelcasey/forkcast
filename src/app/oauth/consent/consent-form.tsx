"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { decideConsent, type ConsentState } from "./actions";

export function ConsentForm({
  authorizationId,
  canApprove,
}: {
  authorizationId: string;
  canApprove: boolean;
}) {
  const [state, action, pending] = useActionState<ConsentState, FormData>(
    decideConsent,
    {},
  );
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="authorization_id" value={authorizationId} />
      {canApprove ? (
        <Button
          type="submit"
          name="decision"
          value="approve"
          size="lg"
          disabled={pending}
        >
          {pending ? "Connecting…" : "Allow"}
        </Button>
      ) : null}
      <Button
        type="submit"
        name="decision"
        value="deny"
        size="lg"
        variant="outline"
        disabled={pending}
      >
        {canApprove ? "Cancel" : "Back to Claude"}
      </Button>
      {state.error ? (
        <p role="alert" className="text-sm text-muted-foreground">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
