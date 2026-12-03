/** A logged meal's display name: what was typed, else its item names. */
export function mealName(meal: {
  input_text: string | null;
  items: unknown;
}): string {
  if (meal.input_text) return meal.input_text;
  if (Array.isArray(meal.items)) {
    const names = meal.items
      .map((i) =>
        i && typeof i === "object" && "name" in i ? String(i.name) : null,
      )
      .filter(Boolean);
    if (names.length) return names.join(", ");
  }
  return "Meal";
}
