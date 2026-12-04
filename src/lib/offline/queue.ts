// Unsynced meal logs, kept in IndexedDB until the server has them.
// The server is the source of truth: entries are deleted once saved.

import type { DayChoice } from "@/lib/meals/meal-math";
import type { FoodEntry } from "@/server/nutrition/types";
import type { MealItem } from "@/lib/meals/item-schema";
import type { Nutrients } from "@/lib/meals/nutrients";

export type QueuedItem = {
  name: string;
  quantity: string;
  calories: number;
  protein_g: number;
  portion: number;
  confidence: "high" | "medium" | "low" | null;
  /** The nutrition-database entry behind an AI-parsed item. */
  food?: FoodEntry;
  amount?: number;
  /** Printed label numbers, or fiber typed in by hand (per portion). */
  nutrients?: Nutrients;
  label?: MealItem["label"];
};

export type QueueEntry = {
  /** Becomes meal_logs.client_id, so a retried sync can't double-save. */
  clientId: string;
  userId: string;
  text: string;
  /** When it was typed; saved as logged_at. */
  queuedAt: string;
  day: DayChoice;
  /** An earlier day picked on the card (YYYY-MM-DD); overrides `day`. */
  date?: string;
  source: "ai" | "manual" | "cache";
  /** The saved meal this log came from. */
  savedMealId?: string;
  savedMealChange?: "none" | "version";
  nickname?: string;
  modifiers?: string[];
  /** The confirm card as it first opened, for edit tracking. */
  parsed?: {
    source: "ai" | "cache";
    items: QueuedItem[];
    ms?: number;
  };
  /** Null = only the line was saved; finish it when online. */
  items: QueuedItem[] | null;
  /** Set when the server rejected it (not for network errors). */
  error?: string;
};

const DB_NAME = "forkcast";
const STORE = "meal-queue";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE, { keyPath: "clientId" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = run(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export const idbQueue = {
  async list(userId: string): Promise<QueueEntry[]> {
    const all = await withStore<QueueEntry[]>("readonly", (s) => s.getAll());
    return all
      .filter((e) => e.userId === userId)
      .sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
  },
  put: (entry: QueueEntry) => withStore("readwrite", (s) => s.put(entry)),
  remove: (clientId: string) =>
    withStore("readwrite", (s) => s.delete(clientId)),
};

export type SaveResult = { error?: string };

/**
 * Sends every complete entry to the server, oldest first. Saved entries are
 * removed; server rejections are kept with their error; a network failure
 * stops the run (still offline) and leaves the rest queued.
 */
export async function syncQueue(
  entries: QueueEntry[],
  deps: {
    save: (entry: QueueEntry & { items: QueuedItem[] }) => Promise<SaveResult>;
    remove: (clientId: string) => Promise<unknown>;
    put: (entry: QueueEntry) => Promise<unknown>;
  },
): Promise<{ saved: number; stoppedOffline: boolean }> {
  let saved = 0;
  for (const entry of entries) {
    if (!entry.items || entry.error) continue;
    let result: SaveResult;
    try {
      result = await deps.save({ ...entry, items: entry.items });
    } catch {
      return { saved, stoppedOffline: true };
    }
    if (result.error) {
      await deps.put({ ...entry, error: result.error });
    } else {
      await deps.remove(entry.clientId);
      saved++;
    }
  }
  return { saved, stoppedOffline: false };
}
