"use server";

import { storedNutrients } from "@/lib/meals/nutrients";
import { refresh } from "next/cache";
import { z } from "zod";
import { dailyParseLimit, getMealParser } from "@/ai/parser";
import type { ParsedItem, ParseResult } from "@/ai/types";
import {
  mealConfidence,
  mealLocalDate,
  mealTotals,
} from "@/lib/meals/meal-math";
import { atSameTimeOn, isLoggableDate } from "@/lib/meals/days";
import { mealEdit } from "@/lib/meals/edits";
import { mealItemsSchema, type MealItem } from "@/lib/meals/item-schema";
import { applyModifiers } from "@/lib/meals/modifiers";
import { mealMatchKey } from "@/lib/meals/normalize";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { localDate } from "@/lib/targets/targets";
import { countParsesSince, logAiCalls } from "@/server/ai-calls";
import { DEMO_DAILY_PARSE_LIMIT, isDemoUser } from "@/server/demo";
import { rememberFoods, type FoodEntry } from "@/server/nutrition";
import {
  findByNickname,
  findSavedMeal,
  markSavedMealUsed,
  nicknameTaken,
  recordSavedMeal,
  searchSavedMeals,
  setNickname,
  versionSavedMeal,
  withPictures,
} from "@/server/saved-meals";

export type ParseResponse =
  | { kind: "parsed"; items: ParsedItem[] }
  | {
      kind: "cache";
      savedMealId: string;
      name: string;
      nickname: string | null;
      useCount: number;
      items: MealItem[];
      /** Modifiers applied to the saved meal ("no rice"). */
      modifiers: string[];
      /** Modifiers that couldn't be applied; shown on the card. */
      unknownModifiers: string[];
    }
  | {
      /** Close to a saved meal: ask before spending an AI call. */
      kind: "similar";
      meal: SuggestedMeal;
    }
  | { kind: "manual"; reason: string };

/** A saved meal offered in suggestions (type-ahead, "same as?"). */
export type SuggestedMeal = {
  id: string;
  name: string;
  nickname: string | null;
  calories: number;
  protein_g: number;
  useCount: number;
  lastUsedAt: string | null;
  items: MealItem[];
  recipeId: string | null;
  /** Picture URL (upload or the recipe's), issue #31. */
  picture?: string | null;
};

/** Fuzzy matches shown while typing, and the bar for "Same as …?". */
const TYPEAHEAD_MIN_SCORE = 0.4;
const SIMILAR_MIN_SCORE = 0.6;

const toSuggested = (m: SuggestedMeal): SuggestedMeal => ({
  id: m.id,
  name: m.name,
  nickname: m.nickname,
  calories: m.calories,
  protein_g: m.protein_g,
  useCount: m.useCount,
  lastUsedAt: m.lastUsedAt,
  items: m.items,
  recipeId: m.recipeId,
});

/** Saved meals matching what's typed so far (no AI). */
export async function suggestSavedMeals(
  text: string,
): Promise<SuggestedMeal[]> {
  const parsed = z.string().max(500).safeParse(text);
  if (!parsed.success) return [];
  const user = await getCurrentUser();
  if (!user) return [];
  const matches = await searchSavedMeals(parsed.data, {
    limit: 5,
    minScore: TYPEAHEAD_MIN_SCORE,
  });
  return withPictures(matches.map(toSuggested));
}

const textSchema = z.string().trim().min(1).max(500);
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Turns one typed line into draft items, or asks for manual entry. Saved
 * meals come first (nickname, then exact text), with no AI call;
 * `reestimate` skips them to estimate a saved meal again.
 */
export async function parseMealText(
  text: string,
  options: { reestimate?: boolean; skipSimilar?: boolean } = {},
): Promise<ParseResponse> {
  const parsed = textSchema.safeParse(text);
  if (!parsed.success) return { kind: "manual", reason: "Type what you ate." };

  const user = await getCurrentUser();
  if (!user) return { kind: "manual", reason: "Sign in again to log meals." };

  // A meal confirmed before needs no AI call.
  if (!options.reestimate) {
    const byNickname = await findByNickname(user.id, parsed.data);
    if (byNickname) {
      const { meal, rest } = byNickname;
      const modified = rest
        ? applyModifiers(meal.items, rest)
        : { items: meal.items, applied: [], unknown: [] };
      if (modified.items.length > 0) {
        return {
          kind: "cache",
          savedMealId: meal.id,
          name: meal.name,
          nickname: meal.nickname,
          useCount: meal.useCount,
          items: modified.items,
          modifiers: modified.applied,
          unknownModifiers: modified.unknown,
        };
      }
    }
    const saved = await findSavedMeal(user.id, parsed.data);
    if (saved) {
      return {
        kind: "cache",
        savedMealId: saved.id,
        name: saved.name,
        nickname: saved.nickname,
        useCount: saved.useCount,
        items: saved.items,
        modifiers: [],
        unknownModifiers: [],
      };
    }
    // Close but not the same text: ask before estimating it again.
    if (!options.skipSimilar) {
      const [best] = await searchSavedMeals(parsed.data, {
        limit: 1,
        minScore: SIMILAR_MIN_SCORE,
      });
      if (best) return { kind: "similar", meal: toSuggested(best) };
    }
  }

  const parser = getMealParser();
  if (!parser) {
    return { kind: "manual", reason: "Enter the numbers for this meal." };
  }

  // Per-user cap on AI calls (rolling 24 hours).
  const since = new Date(Date.now() - DAY_MS).toISOString();
  const limit = (await isDemoUser(user.id))
    ? Math.min(DEMO_DAILY_PARSE_LIMIT, dailyParseLimit())
    : dailyParseLimit();
  if ((await countParsesSince(user.id, since)) >= limit) {
    return {
      kind: "manual",
      reason: "That's the AI limit for today. Enter the numbers.",
    };
  }

  let result: ParseResult;
  try {
    result = await parser.parse({ text: parsed.data });
  } catch {
    return {
      kind: "manual",
      reason: "Couldn't read that one. Enter the numbers.",
    };
  }
  await logAiCalls(user.id, result.usage);

  if (!result.ok) {
    const missing = result.error.match(/^no_match: (.+)$/)?.[1];
    return {
      kind: "manual",
      reason: missing
        ? `Couldn't find ${missing} in the nutrition database. Enter the numbers.`
        : "Couldn't read that one. Enter the numbers.",
    };
  }
  return { kind: "parsed", items: result.items };
}

const saveSchema = z.object({
  clientId: z.uuid(),
  inputText: z.string().trim().max(500),
  source: z.enum(["ai", "manual", "cache"]),
  /** The saved meal this log came from (cache, or re-estimating one). */
  savedMealId: z.uuid().optional(),
  /** "version": save these items to the saved meal going forward. */
  savedMealChange: z.enum(["none", "version"]).default("none"),
  /** Set (or with "" clear) the saved meal's nickname; omit to leave it. */
  nickname: z.string().trim().max(40).optional(),
  /** Modifiers applied to a saved meal for this log ("no rice"). */
  modifiers: z.array(z.string().max(80)).max(10).optional(),
  day: z.enum(["today", "yesterday"]),
  /** The local date to log it under (YYYY-MM-DD); overrides `day`. */
  date: z.iso.date().optional(),
  /** When the meal was typed, for logs queued offline. Defaults to now. */
  loggedAt: z.iso.datetime({ offset: true }).optional(),
  items: mealItemsSchema,
  /** The confirm card as it first opened (AI or saved meal), for edit tracking. */
  parsed: z
    .object({
      source: z.enum(["ai", "cache"]),
      items: mealItemsSchema,
      /** Typing → card, measured on the device. */
      ms: z.number().int().min(0).max(600_000).optional(),
    })
    .optional(),
});

const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;
const MAX_QUEUE_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export type SaveMealInput = z.input<typeof saveSchema>;

export async function saveMealLog(
  input: SaveMealInput,
): Promise<{ error?: string; id?: string }> {
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return { error: "Check the items and numbers." };
  const meal = parsed.data;

  const user = await getCurrentUser();
  if (!user) return { error: "Sign in again to save." };

  // Runs as the user under RLS (no service role).
  const supabase = await createClient();
  const { data: profile } = await supabase
    .from("profiles")
    .select("timezone")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!profile) return { error: "Couldn't load your settings. Try again." };

  const now = new Date();
  const typedAt = meal.loggedAt ? new Date(meal.loggedAt) : now;
  if (
    typedAt.getTime() > now.getTime() + MAX_CLOCK_SKEW_MS ||
    typedAt.getTime() < now.getTime() - MAX_QUEUE_AGE_MS
  ) {
    return { error: "This one is too old to save. Log it again." };
  }
  // An earlier day chosen on the card: that date, at the time it was typed.
  if (
    meal.date &&
    !isLoggableDate(meal.date, localDate(now, profile.timezone))
  ) {
    return { error: "Pick a day in the last week." };
  }
  const localDay =
    meal.date ?? mealLocalDate(typedAt, profile.timezone, meal.day);
  const loggedAt = meal.date
    ? atSameTimeOn(typedAt, meal.date, profile.timezone)
    : typedAt;

  // Nicknames are unique among active saved meals; check before saving.
  const nickname =
    meal.nickname === undefined ? undefined : meal.nickname || null;
  if (
    nickname &&
    (await nicknameTaken(
      user.id,
      nickname,
      mealMatchKey(meal.inputText),
      meal.savedMealId,
    ))
  ) {
    return { error: `"${nickname}" is already a nickname for another meal.` };
  }

  const totals = mealTotals(meal.items);
  const edit = meal.parsed ? mealEdit(meal.parsed.items, meal.items) : null;
  const { data: inserted, error } = await supabase
    .from("meal_logs")
    .insert({
      user_id: user.id,
      client_id: meal.clientId,
      logged_at: loggedAt.toISOString(),
      timezone: profile.timezone,
      local_date: localDay,
      input_text: meal.inputText || null,
      items: meal.items,
      calories: totals.calories,
      protein_g: totals.protein_g,
      nutrients: storedNutrients(meal.items),
      source: meal.source,
      confidence: meal.source === "manual" ? null : mealConfidence(meal.items),
      modifiers: meal.modifiers?.length ? meal.modifiers : null,
      ...(meal.parsed && edit
        ? {
            parsed_source: meal.parsed.source,
            parsed_items: meal.parsed.items,
            parsed_calories: edit.parsed.calories,
            parsed_protein_g: edit.parsed.protein_g,
            edited: edit.edited,
            parse_ms: meal.parsed.ms ?? null,
          }
        : {}),
    })
    .select("id")
    .single();

  // 23505 = this client_id was already saved (a retried tap): treat as saved,
  // without counting the saved meal twice.
  if (error?.code === "23505") return {};
  if (error || !inserted) return { error: "Couldn't save. Try again." };

  // Every confirmed meal becomes (or re-uses) a saved meal. A change to a
  // saved meal makes a new version; "just this time" leaves it as it was.
  let savedMealId: string | null = null;
  if (meal.savedMealId && meal.savedMealChange === "version") {
    savedMealId = await versionSavedMeal(meal.savedMealId, {
      items: meal.items,
      ...totals,
    });
  } else if (meal.savedMealId) {
    savedMealId = await markSavedMealUsed(meal.savedMealId);
  }
  if (!savedMealId && meal.inputText) {
    savedMealId = await recordSavedMeal({
      text: meal.inputText,
      items: meal.items,
      ...totals,
    });
  }
  if (savedMealId) {
    await supabase
      .from("meal_logs")
      .update({ saved_meal_id: savedMealId })
      .eq("id", inserted.id);
    if (nickname !== undefined) {
      const { error: nicknameError } = await setNickname(savedMealId, nickname);
      if (nicknameError) console.error("nickname failed", nicknameError.code);
    }
  }

  // Remember the database entries behind a confirmed meal (foods cache).
  const foods = new Map<string, FoodEntry>();
  for (const item of meal.items) {
    if (item.food)
      foods.set(`${item.food.provider}:${item.food.providerId}`, item.food);
  }
  const remembered = await rememberFoods(user.id, [...foods.values()]);
  if (remembered.error)
    console.error("foods upsert failed", remembered.error.code);

  refresh();
  return { id: inserted.id };
}

const updateSchema = z.object({
  id: z.uuid(),
  /** The local date the meal belongs to (YYYY-MM-DD). */
  date: z.iso.date(),
  items: mealItemsSchema,
  /** The card was switched to typed-in numbers. */
  manual: z.boolean().default(false),
});

export type UpdateMealInput = z.input<typeof updateSchema>;

/**
 * Saves changes to a logged meal (items, amounts, day). Only this log
 * changes: its saved meal stays as it was, and the edit-tracking columns keep
 * describing the card before its first save.
 */
export async function updateMealLog(
  input: UpdateMealInput,
): Promise<{ error?: string }> {
  const parsed = updateSchema.safeParse(input);
  if (!parsed.success) return { error: "Check the items and numbers." };
  const edit = parsed.data;

  const user = await getCurrentUser();
  if (!user) return { error: "Sign in again to save." };

  // As the user under RLS: only their own logs are found or changed.
  const supabase = await createClient();
  const [{ data: profile }, { data: log }] = await Promise.all([
    supabase
      .from("profiles")
      .select("timezone")
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("meal_logs")
      .select("id, logged_at, local_date, source")
      .eq("id", edit.id)
      .eq("user_id", user.id)
      .maybeSingle(),
  ]);
  if (!profile) return { error: "Couldn't load your settings. Try again." };
  if (!log) return { error: "That meal is gone. Refresh and try again." };

  const today = localDate(new Date(), profile.timezone);
  if (edit.date !== log.local_date && !isLoggableDate(edit.date, today)) {
    return { error: "Pick a day in the last week." };
  }

  const source = edit.manual ? "manual" : log.source;
  const totals = mealTotals(edit.items);
  const { error } = await supabase
    .from("meal_logs")
    .update({
      items: edit.items,
      calories: totals.calories,
      protein_g: totals.protein_g,
      nutrients: storedNutrients(edit.items),
      source,
      confidence: source === "manual" ? null : mealConfidence(edit.items),
      local_date: edit.date,
      logged_at: atSameTimeOn(
        new Date(log.logged_at),
        edit.date,
        profile.timezone,
      ).toISOString(),
    })
    .eq("id", edit.id)
    .eq("user_id", user.id);
  if (error) return { error: "Couldn't save. Try again." };

  refresh();
  return {};
}
