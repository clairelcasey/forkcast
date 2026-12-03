"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { forgetCachedPages } from "../service-worker";
import { deleteAccount, type DeleteState } from "./actions";

const CONFIRMATION = "delete";

/** Delete the account, after typing "delete". */
export function DeleteAccount() {
  const [state, action, pending] = useActionState<DeleteState, FormData>(
    deleteAccount,
    {},
  );
  const [typed, setTyped] = useState("");

  return (
    // Forget the cached home page (as on sign-out); a failed delete just
    // re-caches it on the next visit.
    <form
      action={action}
      onSubmit={forgetCachedPages}
      className="flex flex-col gap-3"
    >
      <p className="text-sm text-muted-foreground">
        Deletes your meals, saved meals, workouts, weigh-ins, targets and AI
        history, and disconnects Strava. This can&apos;t be undone.
      </p>
      <label htmlFor="confirm-delete" className="text-sm">
        Type <span className="font-medium">{CONFIRMATION}</span> to confirm
      </label>
      <Input
        id="confirm-delete"
        name="confirm"
        autoComplete="off"
        autoCapitalize="none"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
      />
      {state.error ? (
        <p role="alert" className="text-sm text-muted-foreground">
          {state.error}
        </p>
      ) : null}
      <Button
        type="submit"
        variant="outline"
        disabled={pending || typed.trim().toLowerCase() !== CONFIRMATION}
      >
        {pending ? "Deleting…" : "Delete my account"}
      </Button>
    </form>
  );
}
