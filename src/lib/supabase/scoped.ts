import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

// The claude.ai connector authenticates with a bearer token, not cookies.
// While a connector tool runs, createClient() returns that token's client, so
// the same server helpers (saved meals, targets, foods) work for it, still as
// the user under RLS.
const scope = new AsyncLocalStorage<SupabaseClient<Database>>();

export function runWithClient<T>(
  client: SupabaseClient<Database>,
  fn: () => Promise<T>,
): Promise<T> {
  return scope.run(client, fn);
}

export function scopedClient(): SupabaseClient<Database> | undefined {
  return scope.getStore();
}
