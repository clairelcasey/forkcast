"use server";

import { libraryParams, MAX_QUERY } from "@/lib/library/library";
import { getCurrentUser } from "@/lib/supabase/server";
import { libraryPage, type LibraryPage } from "@/server/library";

/** The next page of the library (read-only, as the user under RLS). */
export async function loadLibraryPage(
  params: { tab: string; sort: string; q: string },
  cursor: string,
): Promise<LibraryPage> {
  const user = await getCurrentUser();
  if (!user) return { rows: [], next: null };
  const p = libraryParams({
    tab: String(params.tab),
    sort: String(params.sort),
    q: String(params.q).slice(0, MAX_QUERY),
  });
  return libraryPage(user.id, p, String(cursor).slice(0, 600));
}
