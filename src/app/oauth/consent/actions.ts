"use server";

import { redirect } from "next/navigation";
import { readAuthorizationId } from "@/lib/connector/consent-path";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { isDemoUser } from "@/server/demo";

export type ConsentState = { error?: string };

/** Sends the browser back to the OAuth client (Claude) with Supabase's answer. */
function backToClient(url: string | undefined): never | ConsentState {
  if (!url || !/^https?:\/\//.test(url)) {
    return { error: "Couldn't finish connecting. Try again from Claude." };
  }
  redirect(url);
}

export async function decideConsent(
  _prev: ConsentState,
  formData: FormData,
): Promise<ConsentState> {
  const id = readAuthorizationId(formData.get("authorization_id"));
  if (!id) return { error: "This link is incomplete. Try again from Claude." };
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const supabase = await createClient();
  const approve = formData.get("decision") === "approve";
  // The demo account can't connect (its data is shared and reset).
  if (approve && (await isDemoUser(user.id))) {
    return { error: "The demo account can't connect to Claude." };
  }
  const { data, error } = approve
    ? await supabase.auth.oauth.approveAuthorization(id, {
        skipBrowserRedirect: true,
      })
    : await supabase.auth.oauth.denyAuthorization(id, {
        skipBrowserRedirect: true,
      });
  if (error) {
    console.error("oauth consent failed", error.code ?? error.status);
    return { error: "This request expired. Try connecting again from Claude." };
  }
  return backToClient(data?.redirect_url);
}
