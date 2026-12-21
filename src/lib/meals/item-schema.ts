import { z } from "zod";
import { foodEntrySchema } from "@/server/nutrition/schema";
import { itemNutrientsSchema } from "./nutrients";

/** One item of a meal, as saved in meal_logs.items and saved_meals.items. */
export const mealItemSchema = z.object({
  name: z.string().trim().min(1).max(120),
  quantity: z.string().trim().max(60),
  /** Per one portion of `quantity`. */
  calories: z.number().min(0).max(5000),
  protein_g: z.number().min(0).max(500),
  /** Share eaten: 0.5 for "split fries". */
  portion: z.number().min(0.1).max(10),
  confidence: z.enum(["high", "medium", "low"]).nullable(),
  /** The nutrition-database entry an AI-parsed item came from. */
  food: foodEntrySchema.optional(),
  /** Amount in the food's basis unit (g or ml). */
  amount: z.number().positive().max(3000).optional(),
  /**
   * Printed carbs, fat, fiber, … per portion, for label items. Items with a
   * `food` take these from the entry × amount instead.
   */
  nutrients: itemNutrientsSchema.optional(),
  /**
   * Numbers estimated rather than looked up (rule 5's exception): by the
   * user, or by Claude while the nutrition database wasn't answering.
   */
  estimate: z.object({ by: z.enum(["user", "claude"]) }).optional(),
  /** Numbers copied from a package label or a chain's published page. */
  label: z
    .object({
      kind: z.enum(["package", "published"]),
      source_url: z.url().max(500).nullable(),
    })
    .optional(),
});

export type MealItem = z.infer<typeof mealItemSchema>;

export const mealItemsSchema = z.array(mealItemSchema).min(1).max(20);
