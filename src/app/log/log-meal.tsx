"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowUp, Loader2, Plus, X } from "lucide-react";
import type { Confidence, ParsedItem } from "@/ai/types";
import type { FoodEntry } from "@/server/nutrition/types";
import type { MealItem } from "@/lib/meals/item-schema";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { MealPicture } from "@/components/meal-picture";
import {
  isLateNight,
  itemMacros,
  mealConfidence,
  mealTotals,
  PORTION_CHIPS,
} from "@/lib/meals/meal-math";
import {
  addDays,
  dayLabel,
  isLoggableDate,
  MAX_DAYS_BACK,
} from "@/lib/meals/days";
import { mealItemsSchema } from "@/lib/meals/item-schema";
import { fiberLabel, itemFiber, itemsFiber } from "@/lib/meals/fiber";
import type { Nutrients } from "@/lib/meals/nutrients";
import { localDate } from "@/lib/targets/targets";
import {
  idbQueue,
  syncQueue,
  type QueuedItem,
  type QueueEntry,
} from "@/lib/offline/queue";
import { cn } from "@/lib/utils";
import { deleteMealLog } from "../meals/actions";
import {
  parseMealText,
  saveMealLog,
  suggestSavedMeals,
  updateMealLog,
  type SuggestedMeal,
} from "./actions";
import { useMealEdit, type EditableMeal } from "./meal-edit";

type DraftItem = {
  key: string;
  name: string;
  quantity: string;
  calories: number;
  protein_g: number;
  portion: number;
  confidence: Confidence | null;
  /** Database entry behind an AI-parsed item; dropped on manual entry. */
  food?: FoodEntry;
  amount?: number;
  /** Per one portion: printed label numbers, or fiber typed in by hand. */
  nutrients?: Nutrients;
  label?: MealItem["label"];
};

type Draft = {
  clientId: string;
  inputText: string;
  /** When the line was typed (ISO). Saved as logged_at for queued meals. */
  typedAt: string;
  /** Finishing a line that was queued offline. */
  fromQueue: boolean;
  source: "ai" | "manual" | "cache";
  /** The saved meal this draft came from (or is re-estimating). */
  savedMealId?: string;
  /** The saved meal as the card opened, to notice edits to it. */
  saved?: SavedContext;
  /** Modifiers applied to the saved meal ("no rice"). */
  modifiers?: string[];
  note: string | null;
  items: DraftItem[];
  /** The card as it first opened (AI or saved meal), for edit tracking. */
  parsed?: QueueEntry["parsed"];
  /** Editing a meal that was already logged: its id and day. */
  edit?: { logId: string; date: string };
};

type SavedContext = {
  name: string;
  nickname: string | null;
  snapshot: string;
  /** Re-estimating: saving always makes a new version. */
  reestimate?: boolean;
};

/** What makes two versions of a meal different. */
const itemsSnapshot = (items: DraftItem[]) =>
  JSON.stringify(
    items.map((i) => [
      i.name,
      i.portion,
      i.calories,
      i.protein_g,
      itemFiber(i) ?? null,
    ]),
  );

/** A saved meal offered for one-tap re-logging. */
export type RecentMeal = {
  id: string;
  name: string;
  nickname: string | null;
  calories: number;
  protein_g: number;
  items: MealItem[];
  recipeId: string | null;
  /** Picture URL (upload or the recipe's), issue #31. */
  picture: string | null;
};

const newKey = () => crypto.randomUUID();

const blankItem = (name = ""): DraftItem => ({
  key: newKey(),
  name,
  quantity: "",
  calories: 0,
  protein_g: 0,
  portion: 1,
  confidence: null,
});

function toDraftItem(item: ParsedItem): DraftItem {
  return {
    key: newKey(),
    name: item.name,
    quantity: item.quantity,
    calories: item.calories,
    protein_g: item.protein_g,
    portion: 1,
    confidence: item.confidence ?? null,
    food: item.food,
    amount: item.amount,
  };
}

/** Saved items keep their portions (a saved "split fries" stays ½). */
function savedToDraftItem(item: MealItem): DraftItem {
  return { ...item, key: newKey() };
}

const timesLabel = (n: number) => (n === 1 ? "once" : `${n} times`);

const toQueuedItems = (items: DraftItem[]): QueuedItem[] =>
  items.map((i) => ({
    name: i.name,
    quantity: i.quantity,
    calories: i.calories,
    protein_g: i.protein_g,
    portion: i.portion,
    confidence: i.confidence,
    ...(i.food ? { food: i.food, amount: i.amount } : {}),
    ...(i.nutrients ? { nutrients: i.nutrients } : {}),
    ...(i.label ? { label: i.label } : {}),
  }));

/** Snapshot of a card's first items, plus how long it took to appear. */
const parsedSnapshot = (
  source: "ai" | "cache",
  items: DraftItem[],
  ms?: number,
): Draft["parsed"] => ({
  source,
  items: toQueuedItems(items),
  ...(ms === undefined ? {} : { ms: Math.round(ms) }),
});

const REESTIMATE_NOTE =
  "Re-estimated. Saving updates the saved meal; past logs keep their numbers.";

const TIMEOUT_NOTE = "That took too long. Enter the numbers.";
/** Show "Still working…" after this long. */
const SLOW_AFTER_MS = 8_000;
/** Give up on the parse and open manual entry after this long. */
const PARSE_TIMEOUT_MS = 25_000;

class ParseTimeout extends Error {}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new ParseTimeout()), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

const OFFLINE_NOTE = "You're offline. Enter the numbers, or finish it later.";

function useOnline() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}

/**
 * The log box, the editable confirm card, and the offline queue: meals
 * saved without a connection wait in IndexedDB and sync when back online.
 */
export function LogMeal({
  date,
  today,
  timeZone,
  userId,
  recent = [],
  prefill = null,
}: {
  /** The day shown on the home screen; new meals default to it. */
  date: string;
  today: string;
  timeZone: string;
  userId: string;
  recent?: RecentMeal[];
  /** From a /?log= link: shown in the box and looked up right away. */
  prefill?: string | null;
}) {
  const router = useRouter();
  const online = useOnline();
  const [text, setText] = useState(prefill ?? "");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [queue, setQueue] = useState<QueueEntry[]>([]);
  const [pending, startTransition] = useTransition();
  /** A line being read (parse in flight), for the loading card. */
  const [reading, setReading] = useState<Reading | null>(null);
  const [slow, setSlow] = useState(false);
  /** The "Log again" chip being saved. */
  const [relogging, setRelogging] = useState<string | null>(null);

  // "Still working…" once a parse takes longer than usual.
  useEffect(() => {
    if (!reading) return;
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [reading]);
  const [flash, setFlash] = useState<Flash | null>(null);
  const [matches, setMatches] = useState<SuggestedMeal[]>([]);
  const [similar, setSimilar] = useState<Similar | null>(null);
  // A meal tapped in the list opens here for editing (not over another card).
  const { register } = useMealEdit();
  const busy = Boolean(draft) || pending || Boolean(similar);
  useEffect(() => {
    register(
      busy
        ? null
        : (meal) => {
            setMatches([]);
            setDraft(editDraft(meal));
          },
    );
    return () => register(null);
  }, [register, busy]);
  const latestQuery = useRef(0);

  // Type-ahead: saved meals matching what's typed so far (debounced).
  useEffect(() => {
    const query = text.trim();
    if (draft || similar || !online || query.length < 2) return;
    const id = ++latestQuery.current;
    const timer = setTimeout(() => {
      suggestSavedMeals(query)
        .then((found) => {
          if (id === latestQuery.current) setMatches(found);
        })
        .catch(() => {});
    }, 200);
    return () => clearTimeout(timer);
  }, [text, draft, similar, online]);
  const showMatches =
    !draft && !similar && text.trim().length >= 2 && matches.length > 0;

  // The "Logged … Undo" note fades after a few seconds.
  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(null), 8000);
    return () => clearTimeout(timer);
  }, [flash]);

  const reloadQueue = useCallback(async () => {
    try {
      setQueue(await idbQueue.list(userId));
    } catch {
      // IndexedDB unavailable (e.g. private mode): no offline queue.
    }
  }, [userId]);

  const sync = useCallback(async () => {
    let entries: QueueEntry[];
    try {
      entries = await idbQueue.list(userId);
    } catch {
      return;
    }
    const { saved } = await syncQueue(entries, {
      save: (e) =>
        saveMealLog({
          clientId: e.clientId,
          inputText: e.text,
          source: e.source,
          savedMealId: e.savedMealId,
          savedMealChange: e.savedMealChange,
          nickname: e.nickname,
          modifiers: e.modifiers,
          day: e.day,
          date: e.date,
          loggedAt: e.queuedAt,
          items: e.items,
          parsed: e.parsed,
        }),
      remove: idbQueue.remove,
      put: idbQueue.put,
    });
    await reloadQueue();
    if (saved > 0) router.refresh();
  }, [userId, reloadQueue, router]);

  // Show the queue on load (even offline); sync on load, when the
  // connection returns, and when the app is reopened.
  useEffect(() => {
    idbQueue
      .list(userId)
      .then(setQueue)
      .catch(() => {});
    const syncIfOnline = () => {
      if (navigator.onLine && document.visibilityState === "visible") {
        void sync();
      }
    };
    syncIfOnline();
    window.addEventListener("online", syncIfOnline);
    document.addEventListener("visibilitychange", syncIfOnline);
    return () => {
      window.removeEventListener("online", syncIfOnline);
      document.removeEventListener("visibilitychange", syncIfOnline);
    };
  }, [sync, userId]);

  async function enqueue(entry: Omit<QueueEntry, "userId">) {
    await idbQueue.put({ ...entry, userId });
    await reloadQueue();
  }

  function openDraft(
    inputText: string,
    base: Pick<Draft, "clientId" | "typedAt" | "fromQueue">,
    reestimate?: Pick<Draft, "savedMealId" | "saved">,
    { skipSimilar = false }: { skipSimilar?: boolean } = {},
  ) {
    const manualDraft = (note: string): Draft => ({
      ...base,
      ...reestimate,
      inputText,
      source: "manual",
      note,
      items: [blankItem(inputText)],
    });
    if (!navigator.onLine) {
      setDraft(manualDraft(OFFLINE_NOTE));
      return;
    }
    setReading({ text: inputText, reestimate: Boolean(reestimate) });
    const started = performance.now();
    startTransition(async () => {
      try {
        const result = await withTimeout(
          parseMealText(inputText, {
            reestimate: Boolean(reestimate),
            skipSimilar,
          }),
          PARSE_TIMEOUT_MS,
        );
        const elapsed = performance.now() - started;
        if (result.kind === "parsed") {
          const items = result.items.map(toDraftItem);
          setDraft({
            ...base,
            ...reestimate,
            inputText,
            source: "ai",
            note: reestimate ? REESTIMATE_NOTE : null,
            items,
            parsed: parsedSnapshot("ai", items, elapsed),
          });
        } else if (result.kind === "cache") {
          const items = result.items.map(savedToDraftItem);
          setDraft({
            ...base,
            inputText,
            source: "cache",
            savedMealId: result.savedMealId,
            saved: {
              name: result.name,
              nickname: result.nickname,
              snapshot: itemsSnapshot(items),
            },
            modifiers: result.modifiers,
            note: [
              `Saved meal · logged ${timesLabel(result.useCount)}`,
              result.modifiers.length
                ? `With ${result.modifiers.join(", ")}`
                : "",
              result.unknownModifiers.length
                ? `Couldn't apply "${result.unknownModifiers.join(", ")}". Adjust below.`
                : "",
            ]
              .filter(Boolean)
              .join(". "),
            items,
            parsed: parsedSnapshot("cache", items, elapsed),
          });
        } else {
          if (result.kind === "similar") {
            setSimilar({ meal: result.meal, inputText, base });
            return;
          }
          setDraft(manualDraft(result.reason));
        }
      } catch (err) {
        // Too slow, or the request failed (treated as offline).
        setDraft(
          manualDraft(
            err instanceof ParseTimeout ? TIMEOUT_NOTE : OFFLINE_NOTE,
          ),
        );
      } finally {
        setReading(null);
      }
    });
  }

  // A /?log= link: look the line up once, then drop it from the address so a
  // reload doesn't look it up again. Nothing is saved until the card is.
  const prefillDone = useRef(false);
  useEffect(() => {
    if (!prefill || prefillDone.current) return;
    prefillDone.current = true;
    openDraft(prefill, {
      clientId: crypto.randomUUID(),
      typedAt: new Date().toISOString(),
      fromQueue: false,
    });
    router.replace(date === today ? "/" : `/?day=${date}`, { scroll: false });
    // Runs once per page load; the link's line doesn't change after that.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const inputText = text.trim();
    if (!inputText || pending || draft || similar) return;
    openDraft(inputText, {
      clientId: crypto.randomUUID(),
      typedAt: new Date().toISOString(),
      fromQueue: false,
    });
  }

  function finishQueued(entry: QueueEntry) {
    if (draft) return;
    openDraft(entry.text, {
      clientId: entry.clientId,
      typedAt: entry.queuedAt,
      fromQueue: true,
    });
  }

  /** One tap logs a recent meal as is; late at night it asks for the day. */
  /** Opens a saved meal on the confirm card (type-ahead, "same as?"). */
  function openSaved(
    meal: SuggestedMeal,
    inputText: string,
    base: Pick<Draft, "clientId" | "typedAt" | "fromQueue">,
  ) {
    const items = meal.items.map(savedToDraftItem);
    setMatches([]);
    setSimilar(null);
    setDraft({
      ...base,
      inputText,
      source: "cache",
      savedMealId: meal.id,
      saved: {
        name: meal.name,
        nickname: meal.nickname,
        snapshot: itemsSnapshot(items),
      },
      note: `Saved meal · logged ${timesLabel(meal.useCount)}`,
      items,
      parsed: parsedSnapshot("cache", items),
    });
  }

  function pickMatch(meal: SuggestedMeal) {
    if (draft || pending) return;
    setText(meal.name);
    openSaved(meal, meal.name, {
      clientId: crypto.randomUUID(),
      typedAt: new Date().toISOString(),
      fromQueue: false,
    });
  }

  function relog(meal: RecentMeal) {
    if (draft || pending) return;
    const base = {
      clientId: crypto.randomUUID(),
      typedAt: new Date().toISOString(),
      fromQueue: false,
    };
    if (date === today && isLateNight(new Date(base.typedAt), timeZone)) {
      const items = meal.items.map(savedToDraftItem);
      setDraft({
        ...base,
        inputText: meal.name,
        source: "cache",
        savedMealId: meal.id,
        saved: {
          name: meal.name,
          nickname: meal.nickname,
          snapshot: itemsSnapshot(items),
        },
        note: "Saved meal",
        items,
        parsed: parsedSnapshot("cache", items),
      });
      return;
    }
    const entry: Omit<QueueEntry, "userId"> = {
      clientId: base.clientId,
      text: meal.name,
      queuedAt: base.typedAt,
      day: "today",
      ...(date === today ? {} : { date }),
      source: "cache",
      savedMealId: meal.id,
      items: meal.items,
    };
    setRelogging(meal.id);
    startTransition(async () => {
      try {
        await saveRelog();
      } finally {
        setRelogging(null);
      }
    });
    async function saveRelog() {
      if (!navigator.onLine) {
        await enqueue(entry);
        setFlash({ name: meal.name, logId: null });
        return;
      }
      try {
        const result = await saveMealLog({
          clientId: entry.clientId,
          inputText: entry.text,
          source: "cache",
          savedMealId: meal.id,
          day: "today",
          ...(date === today ? {} : { date }),
          items: meal.items,
        });
        setFlash(
          result.error
            ? { name: meal.name, logId: null, error: result.error }
            : { name: meal.name, logId: result.id ?? null },
        );
      } catch {
        await enqueue(entry);
        setFlash({ name: meal.name, logId: null });
      }
    }
  }

  /** Estimates a saved meal again; saving it makes a new version. */
  function reestimate(current: Draft) {
    if (!current.savedMealId || !current.saved) return;
    openDraft(
      current.saved.name,
      {
        clientId: current.clientId,
        typedAt: current.typedAt,
        fromQueue: current.fromQueue,
      },
      {
        savedMealId: current.savedMealId,
        saved: { ...current.saved, reestimate: true },
      },
    );
  }

  function undo(logId: string) {
    setFlash(null);
    startTransition(() => deleteMealLog(logId));
  }

  async function discard(entry: QueueEntry) {
    await idbQueue.remove(entry.clientId);
    await reloadQueue();
  }

  return (
    <>
      <form onSubmit={submit} className="relative">
        <Input
          aria-label="What did you eat?"
          placeholder="What did you eat?"
          value={text}
          onChange={(e) => setText(e.target.value)}
          enterKeyHint="go"
          autoComplete="off"
          maxLength={500}
          disabled={pending || draft !== null || similar !== null}
          className="pr-12"
        />
        <Button
          type="submit"
          size="icon"
          aria-label="Log it"
          disabled={
            !text.trim() || pending || draft !== null || similar !== null
          }
          aria-busy={reading !== null}
          className="absolute top-1 right-1"
        >
          {reading ? <Loader2 className="animate-spin" /> : <ArrowUp />}
        </Button>
      </form>

      {!online ? (
        <p className="-mt-3 text-sm text-muted-foreground">
          Offline. Meals you save will sync when you&apos;re back online.
        </p>
      ) : null}

      {showMatches ? (
        <section aria-label="Matching saved meals" className="-mt-3">
          <ul className="divide-y overflow-hidden rounded-xl border">
            {matches.map((meal) => (
              <li key={meal.id}>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => pickMatch(meal)}
                  className="flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left text-sm transition-colors hover:bg-accent disabled:opacity-50"
                >
                  {meal.picture ? (
                    <MealPicture src={meal.picture} size="md" />
                  ) : null}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{meal.name}</span>
                    {meal.nickname || meal.recipeId ? (
                      <span className="block truncate text-xs text-muted-foreground">
                        {[meal.recipeId ? "Recipe" : null, meal.nickname]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    ) : null}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {Math.round(meal.calories)} kcal ·{" "}
                    {Math.round(meal.protein_g)}g
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {reading && !draft ? (
        <ReadingCard reestimate={reading.reestimate} slow={slow} />
      ) : null}

      {similar ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Same as your {similar.meal.name}
              {similar.meal.lastUsedAt
                ? ` from ${shortDate(similar.meal.lastUsedAt, timeZone)}`
                : ""}
              ?
            </CardTitle>
            <p className="text-sm text-muted-foreground tabular-nums">
              {Math.round(similar.meal.calories)} kcal ·{" "}
              {Math.round(similar.meal.protein_g)}g protein
            </p>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              onClick={() =>
                openSaved(similar.meal, similar.inputText, similar.base)
              }
            >
              Yes, use it
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                const { inputText, base } = similar;
                setSimilar(null);
                openDraft(inputText, base, undefined, { skipSimilar: true });
              }}
            >
              No, it&apos;s new
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {flash ? (
        <p
          role="status"
          className="-mt-3 flex items-center gap-1 text-sm text-muted-foreground"
        >
          <span className="min-w-0 truncate">
            {flash.error ?? `Logged ${flash.name}.`}
          </span>
          {flash.logId ? (
            <Button
              type="button"
              variant="link"
              className="h-auto shrink-0 p-0"
              onClick={() => undo(flash.logId!)}
            >
              Undo
            </Button>
          ) : null}
        </p>
      ) : null}

      {!draft && !similar && !reading && !showMatches && recent.length > 0 ? (
        <section aria-label="Recent meals">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-medium">Log again</h2>
            <Link
              href="/meals"
              className="-my-3 flex h-11 items-center px-1 text-sm text-muted-foreground underline-offset-4 hover:underline"
            >
              Saved meals
            </Link>
          </div>
          <ul className="flex flex-wrap gap-2">
            {recent.map((meal) => (
              <li key={meal.id} className="max-w-full">
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => relog(meal)}
                  aria-busy={relogging === meal.id}
                  className={cn(
                    "flex h-11 max-w-full items-center gap-1.5 rounded-full border bg-background px-4 text-sm transition-colors hover:bg-accent disabled:opacity-50",
                    meal.picture && relogging !== meal.id && "pl-1.5",
                  )}
                >
                  {relogging === meal.id ? (
                    <Loader2 className="size-4 shrink-0 animate-spin" />
                  ) : meal.picture ? (
                    <MealPicture src={meal.picture} size="sm" />
                  ) : null}
                  <span className="truncate">{meal.name}</span>
                  {meal.recipeId ? <RecipeBadge /> : null}
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {relogging === meal.id
                      ? "Logging…"
                      : `${Math.round(meal.calories)} kcal`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {draft ? (
        <ConfirmCard
          // Remount per meal so field state starts fresh.
          key={draft.clientId}
          draft={draft}
          viewedDate={date}
          today={today}
          timeZone={timeZone}
          onChange={setDraft}
          onReestimate={() => reestimate(draft)}
          onQueue={async (entry) => {
            await enqueue(entry);
            setDraft(null);
            setText("");
          }}
          onDone={async () => {
            if (draft.fromQueue) {
              await idbQueue.remove(draft.clientId).catch(() => {});
              await reloadQueue();
            }
            setDraft(null);
            setText("");
          }}
          onCancel={() => setDraft(null)}
        />
      ) : null}

      <QueueList
        entries={queue}
        online={online}
        busy={draft !== null || pending}
        onFinish={finishQueued}
        onDiscard={discard}
      />
    </>
  );
}

function QueueList({
  entries,
  online,
  busy,
  onFinish,
  onDiscard,
}: {
  entries: QueueEntry[];
  online: boolean;
  busy: boolean;
  onFinish: (entry: QueueEntry) => void;
  onDiscard: (entry: QueueEntry) => void;
}) {
  if (entries.length === 0) return null;
  return (
    <section aria-label="Not saved yet">
      <h2 className="mb-2 text-sm font-medium">Not saved yet</h2>
      <ul className="divide-y rounded-xl border border-dashed">
        {entries.map((entry) => {
          const totals = entry.items ? mealTotals(entry.items) : null;
          return (
            <li
              key={entry.clientId}
              className="flex items-center gap-2 py-3 pr-1 pl-4"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{entry.text}</p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {entry.error
                    ? entry.error
                    : totals
                      ? `${totals.calories} kcal · ${totals.protein_g}g protein · syncs when online`
                      : "Not logged yet. Finish it when online."}
                </p>
              </div>
              {!entry.items ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!online || busy}
                  onClick={() => onFinish(entry)}
                >
                  Finish
                </Button>
              ) : null}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Discard ${entry.text}`}
                className="size-11 text-muted-foreground"
                onClick={() => onDiscard(entry)}
              >
                <X />
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ConfirmCard({
  draft,
  viewedDate,
  today,
  timeZone,
  onChange,
  onReestimate,
  onQueue,
  onDone,
  onCancel,
}: {
  draft: Draft;
  viewedDate: string;
  today: string;
  timeZone: string;
  onChange: (draft: Draft) => void;
  onReestimate: () => void;
  onQueue: (entry: Omit<QueueEntry, "userId">) => Promise<void>;
  onDone: () => Promise<void>;
  onCancel: () => void;
}) {
  const [saving, startSaving] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // Decided once when the card opens, so the question doesn't change
  // mid-edit. Late at night a new meal for today asks which day it's for.
  const [askDay] = useState(
    () =>
      !draft.edit &&
      viewedDate === today &&
      isLateNight(new Date(draft.typedAt), timeZone),
  );
  const [date, setDate] = useState<string | null>(() => {
    if (draft.edit) return draft.edit.date;
    if (askDay) return null;
    // A line queued offline belongs to the day it was typed.
    if (draft.fromQueue) {
      const typed = localDate(new Date(draft.typedAt), timeZone);
      return isLoggableDate(typed, today) ? typed : today;
    }
    return viewedDate;
  });
  const editing = Boolean(draft.edit);
  const [nickname, setNicknameText] = useState(draft.saved?.nickname ?? "");
  const [change, setChange] = useState<"none" | "version" | null>(null);

  // Editing a saved meal asks whether the edit is for this log only.
  const editedSaved =
    Boolean(draft.savedMealId && draft.saved && !draft.saved.reestimate) &&
    itemsSnapshot(draft.items) !== draft.saved?.snapshot;
  const savedMealChange: "none" | "version" = draft.saved?.reestimate
    ? "version"
    : editedSaved
      ? (change ?? "none")
      : "none";
  const nicknameChange =
    nickname.trim() === (draft.saved?.nickname ?? "")
      ? undefined
      : nickname.trim();

  const manual = draft.source === "manual";
  const totals = mealTotals(draft.items);
  const fiber = fiberLabel(itemsFiber(draft.items));
  const confidence = manual ? null : mealConfidence(draft.items);
  const canSave =
    draft.items.length > 0 &&
    draft.items.every((i) => i.name.trim()) &&
    date !== null &&
    (!editedSaved || change !== null) &&
    !saving;

  const updateItem = (key: string, patch: Partial<DraftItem>) =>
    onChange({
      ...draft,
      items: draft.items.map((i) => (i.key === key ? { ...i, ...patch } : i)),
    });

  const removeItem = (key: string) =>
    onChange({ ...draft, items: draft.items.filter((i) => i.key !== key) });

  // Manual numbers are what was eaten, so fold portions into them.
  const switchToManual = () =>
    onChange({
      ...draft,
      source: "manual",
      note: null,
      items: draft.items.map((i) => {
        // Keep the fiber number (portion folded in) as a typed one.
        const fiber = itemFiber(i);
        return {
          ...i,
          ...itemMacros(i),
          portion: 1,
          confidence: null,
          // Typed numbers no longer come from the database entry or label.
          food: undefined,
          amount: undefined,
          label: undefined,
          nutrients: fiber === undefined ? undefined : { fiber_g: fiber },
        };
      }),
    });

  const queueEntry = (
    items: QueueEntry["items"],
  ): Omit<QueueEntry, "userId"> => ({
    clientId: draft.clientId,
    text: draft.inputText,
    queuedAt: draft.typedAt,
    day: "today",
    date: date ?? today,
    source: draft.source,
    savedMealId: draft.savedMealId,
    savedMealChange,
    nickname: nicknameChange,
    modifiers: draft.modifiers,
    items,
    parsed: draft.parsed,
  });

  function save() {
    if (!canSave || date === null) return;
    setError(null);
    const items = toQueuedItems(draft.items);
    if (draft.edit) {
      const logId = draft.edit.logId;
      startSaving(async () => {
        if (!navigator.onLine) {
          setError("Editing needs a connection. Try again when you're online.");
          return;
        }
        let result: { error?: string };
        try {
          result = await updateMealLog({ id: logId, date, items, manual });
        } catch {
          result = { error: "Couldn't save. Try again." };
        }
        if (result.error) setError(result.error);
        else await onDone();
      });
      return;
    }
    startSaving(async () => {
      // No connection: keep it in the queue; it syncs when back online.
      if (!navigator.onLine) return onQueue(queueEntry(items));
      let result: { error?: string };
      try {
        result = await saveMealLog({
          clientId: draft.clientId,
          inputText: draft.inputText,
          source: draft.source,
          savedMealId: draft.savedMealId,
          savedMealChange,
          nickname: nicknameChange,
          modifiers: draft.modifiers,
          day: "today",
          date,
          // Queued lines keep the time they were typed.
          loggedAt: draft.fromQueue ? draft.typedAt : undefined,
          items,
          parsed: draft.parsed,
        });
      } catch {
        return onQueue(queueEntry(items));
      }
      if (result.error) setError(result.error);
      else await onDone();
    });
  }

  const offline = draft.note === OFFLINE_NOTE;

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div className="min-w-0">
          <CardTitle className="text-base">
            {editing
              ? "Edit this meal"
              : manual
                ? "Enter this meal"
                : "Check this meal"}
          </CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">
            {draft.note ??
              (confidence ? `${capitalize(confidence)} confidence` : null)}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Cancel"
          className="-mt-2 -mr-2 size-11 text-muted-foreground"
          onClick={onCancel}
        >
          <X />
        </Button>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        <ul className="flex flex-col gap-4">
          {draft.items.map((item) =>
            manual ? (
              <ManualItem
                key={item.key}
                item={item}
                onChange={(patch) => updateItem(item.key, patch)}
                onRemove={
                  draft.items.length > 1
                    ? () => removeItem(item.key)
                    : undefined
                }
              />
            ) : (
              <ParsedItemRow
                key={item.key}
                item={item}
                onPortion={(portion) => updateItem(item.key, { portion })}
                onRemove={() => removeItem(item.key)}
              />
            ),
          )}
        </ul>

        {manual ? (
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              onChange({ ...draft, items: [...draft.items, blankItem()] })
            }
          >
            <Plus /> Add item
          </Button>
        ) : null}

        <p className="flex justify-between border-t pt-3 text-sm tabular-nums">
          <span className="text-muted-foreground">Total</span>
          <span className="font-medium">
            {totals.calories} kcal · {totals.protein_g}g protein
            {fiber ? ` · ${fiber}` : null}
          </span>
        </p>

        {!editing ? (
          <div className="flex flex-col gap-1">
            <label
              htmlFor={`${draft.clientId}-nick`}
              className="text-xs text-muted-foreground"
            >
              Nickname (optional)
            </label>
            <Input
              id={`${draft.clientId}-nick`}
              value={nickname}
              onChange={(e) => setNicknameText(e.target.value)}
              placeholder="e.g. usual bowl"
              maxLength={40}
              autoComplete="off"
            />
          </div>
        ) : null}

        {editedSaved ? (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm">
              Save this change to the saved meal?
            </legend>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["none", "Just this time"],
                  ["version", "Update saved meal"],
                ] as const
              ).map(([value, label]) => (
                <Button
                  key={value}
                  type="button"
                  variant={change === value ? "default" : "outline"}
                  aria-pressed={change === value}
                  onClick={() => setChange(value)}
                >
                  {label}
                </Button>
              ))}
            </div>
          </fieldset>
        ) : null}

        <DayPicker
          id={`${draft.clientId}-day`}
          value={date}
          today={today}
          question={askDay}
          onChange={setDate}
        />

        {error ? (
          <p role="alert" className="text-sm text-muted-foreground">
            {error}
          </p>
        ) : null}

        <Button type="button" size="lg" disabled={!canSave} onClick={save}>
          {saving ? "Saving…" : "Save"}
        </Button>
        {!manual ? (
          <Button type="button" variant="ghost" onClick={switchToManual}>
            Enter numbers instead
          </Button>
        ) : null}
        {!editing && draft.source === "cache" && draft.saved ? (
          <Button
            type="button"
            variant="ghost"
            disabled={saving}
            onClick={onReestimate}
          >
            Re-estimate
          </Button>
        ) : null}
        {offline && !draft.fromQueue ? (
          <Button
            type="button"
            variant="ghost"
            disabled={saving}
            onClick={() => startSaving(() => onQueue(queueEntry(null)))}
          >
            Finish later
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}

function ParsedItemRow({
  item,
  onPortion,
  onRemove,
}: {
  item: DraftItem;
  onPortion: (portion: number) => void;
  onRemove: () => void;
}) {
  const macros = itemMacros(item);
  const fiber = itemFiber(item);
  return (
    <li className="flex flex-col gap-2">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{item.name}</p>
          <p className="text-xs text-muted-foreground tabular-nums">
            {[
              [
                item.quantity,
                item.portion !== 1 ? `× ${formatPortion(item.portion)}` : "",
              ]
                .filter(Boolean)
                .join(" "),
              `${macros.calories} kcal`,
              `${macros.protein_g}g protein`,
              // Only where it adds something: most proteins have none.
              fiber ? `${Math.round(fiber * 10) / 10}g fiber` : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {item.confidence === "low" ? (
            <p className="text-xs text-muted-foreground">
              Amount is a guess. Pick a size.
            </p>
          ) : null}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Remove ${item.name}`}
          className="-mt-2 size-11 text-muted-foreground"
          onClick={onRemove}
        >
          <X />
        </Button>
      </div>
      <div
        role="group"
        aria-label={`Amount of ${item.name}`}
        className="flex gap-2"
      >
        {PORTION_CHIPS.map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={item.portion === p}
            onClick={() => onPortion(p)}
            className={cn(
              "h-9 min-w-11 rounded-full border px-3 text-sm tabular-nums transition-colors",
              item.portion === p
                ? "border-primary bg-primary text-primary-foreground"
                : "bg-background text-foreground hover:bg-accent",
            )}
          >
            {formatPortion(p)}
          </button>
        ))}
      </div>
    </li>
  );
}

function ManualItem({
  item,
  onChange,
  onRemove,
}: {
  item: DraftItem;
  onChange: (patch: Partial<DraftItem>) => void;
  onRemove?: () => void;
}) {
  const id = item.key;
  return (
    <li className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Input
          aria-label="Item"
          placeholder="Item"
          defaultValue={item.name}
          onChange={(e) => onChange({ name: e.target.value })}
          maxLength={120}
        />
        {onRemove ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Remove ${item.name || "item"}`}
            className="size-11 text-muted-foreground"
            onClick={onRemove}
          >
            <X />
          </Button>
        ) : null}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <NumberField
          id={`${id}-cal`}
          label="Calories"
          defaultValue={item.calories}
          onChange={(calories) => onChange({ calories })}
        />
        <NumberField
          id={`${id}-pro`}
          label="Protein (g)"
          defaultValue={item.protein_g}
          onChange={(protein_g) => onChange({ protein_g })}
        />
        <NumberField
          id={`${id}-fib`}
          label="Fiber (g)"
          optional
          defaultValue={item.nutrients?.fiber_g}
          onChange={(fiber_g) =>
            onChange({
              // Blank means unknown, not zero.
              nutrients: fiber_g === undefined ? undefined : { fiber_g },
            })
          }
        />
      </div>
    </li>
  );
}

function NumberField(
  props: {
    id: string;
    label: string;
  } & (
    | {
        optional?: false;
        defaultValue: number;
        onChange: (value: number) => void;
      }
    | {
        /** Blank stays unknown (undefined) instead of 0. */
        optional: true;
        defaultValue: number | undefined;
        onChange: (value: number | undefined) => void;
      }
  ),
) {
  const { id, label, defaultValue } = props;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </label>
      <Input
        id={id}
        type="text"
        inputMode="decimal"
        placeholder={props.optional ? "–" : "0"}
        defaultValue={
          defaultValue || (props.optional && defaultValue === 0)
            ? String(defaultValue)
            : ""
        }
        onChange={(e) => {
          const text = e.target.value.trim();
          const n = Number(text.replace(",", "."));
          const valid = Number.isFinite(n) && n >= 0;
          if (props.optional) props.onChange(text && valid ? n : undefined);
          else props.onChange(valid ? n : 0);
        }}
        className="tabular-nums"
      />
    </div>
  );
}

function formatPortion(p: number) {
  const whole = Math.floor(p);
  const half = p - whole === 0.5;
  if (half) return whole === 0 ? "½" : `${whole}½`;
  return `${p}×`;
}

const capitalize = (s: string) => s[0].toUpperCase() + s.slice(1);

type Flash = { name: string; logId: string | null; error?: string };

type Similar = {
  meal: SuggestedMeal;
  inputText: string;
  base: Pick<Draft, "clientId" | "typedAt" | "fromQueue">;
};

/** "Nov 12", or "today" / "yesterday" in the user's timezone. */
function shortDate(iso: string, timeZone: string): string {
  const day = (d: Date) =>
    new Intl.DateTimeFormat("en-CA", { timeZone }).format(d);
  const now = new Date();
  const then = new Date(iso);
  if (day(then) === day(now)) return "today";
  if (day(then) === day(new Date(now.getTime() - 86_400_000)))
    return "yesterday";
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
  }).format(then);
}

type Reading = { text: string; reestimate: boolean };

/** Placeholder shown while a line is read; replaced by the confirm card. */
function ReadingCard({
  reestimate,
  slow,
}: {
  reestimate: boolean;
  slow: boolean;
}) {
  return (
    <Card aria-busy="true">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Loader2 className="size-4 animate-spin text-muted-foreground" />
          {reestimate ? "Re-estimating…" : "Reading your meal…"}
        </CardTitle>
        <p
          role="status"
          aria-live="polite"
          className="text-sm text-muted-foreground"
        >
          {slow ? "Still working…" : "Looking up the nutrition data."}
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4" aria-hidden="true">
        {[0, 1].map((i) => (
          <div key={i} className="flex flex-col gap-2">
            <div className="h-4 w-2/5 animate-pulse rounded bg-muted" />
            <div className="h-3 w-3/5 animate-pulse rounded bg-muted" />
            <div className="flex gap-2">
              {[0, 1, 2, 3].map((j) => (
                <div
                  key={j}
                  className="h-9 w-12 animate-pulse rounded-full bg-muted"
                />
              ))}
            </div>
          </div>
        ))}
        <div className="h-11 animate-pulse rounded-md bg-muted" />
      </CardContent>
    </Card>
  );
}

/**
 * Which day a meal is for: Today, Yesterday, or an earlier day in the last
 * week. `question` asks before anything is picked (late at night).
 */
function DayPicker({
  id,
  value,
  today,
  question,
  onChange,
}: {
  id: string;
  value: string | null;
  today: string;
  question: boolean;
  onChange: (date: string) => void;
}) {
  const yesterday = addDays(today, -1);
  const earlier = value !== null && value < yesterday;
  const [picking, setPicking] = useState(earlier);
  const chip = (selected: boolean) =>
    cn(
      "h-9 rounded-full border px-3 text-sm transition-colors",
      selected
        ? "border-primary bg-primary text-primary-foreground"
        : "bg-background text-foreground hover:bg-accent",
    );
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm">
        {question ? "Which day is this for?" : "Day"}
      </legend>
      <div className="flex flex-wrap gap-2">
        {[today, yesterday].map((d) => (
          <button
            key={d}
            type="button"
            aria-pressed={value === d}
            className={chip(value === d)}
            onClick={() => {
              setPicking(false);
              onChange(d);
            }}
          >
            {dayLabel(d, today)}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={earlier}
          className={chip(earlier || picking)}
          onClick={() => {
            setPicking(true);
            if (!earlier) onChange(addDays(today, -2));
          }}
        >
          {earlier && value ? dayLabel(value, today) : "Earlier…"}
        </button>
      </div>
      {picking ? (
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">Date</span>
          <Input
            id={id}
            type="date"
            className="h-11 w-auto"
            min={addDays(today, -MAX_DAYS_BACK)}
            max={addDays(today, -2)}
            value={earlier && value ? value : addDays(today, -2)}
            onChange={(e) => {
              if (isLoggableDate(e.target.value, today))
                onChange(e.target.value);
            }}
          />
        </label>
      ) : null}
    </fieldset>
  );
}

/** A logged meal opened for editing, as a draft for the confirm card. */
function editDraft(meal: EditableMeal): Draft {
  const parsed = mealItemsSchema.safeParse(meal.items);
  const items: DraftItem[] = parsed.success
    ? parsed.data.map(savedToDraftItem)
    : [blankItem(meal.inputText ?? "")];
  return {
    clientId: crypto.randomUUID(),
    inputText: meal.inputText ?? "",
    typedAt: new Date().toISOString(),
    fromQueue: false,
    source: meal.source,
    note: "Changes apply to this log only.",
    items,
    edit: { logId: meal.id, date: meal.localDate },
  };
}

/** Marks a recipe's serving among saved meals (issue #56). */
function RecipeBadge() {
  return (
    <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[11px] leading-none text-muted-foreground">
      Recipe
    </span>
  );
}
