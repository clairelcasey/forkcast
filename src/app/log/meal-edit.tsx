"use client";

import { createContext, useCallback, useContext, useMemo, useRef } from "react";

// Tapping a logged meal opens it on the confirm card for editing. The meal
// list and the log box are far apart on the page, so the log box registers
// its "open for editing" handler here and the list calls it.

export type EditableMeal = {
  id: string;
  inputText: string | null;
  items: unknown;
  localDate: string;
  source: "ai" | "cache" | "manual";
};

type Handler = (meal: EditableMeal) => void;

type MealEdit = {
  /** The log box sets (or clears) its handler. */
  register: (handler: Handler | null) => void;
  edit: Handler;
};

const MealEditContext = createContext<MealEdit>({
  register: () => {},
  edit: () => {},
});

export function MealEditProvider({ children }: { children: React.ReactNode }) {
  const handler = useRef<Handler | null>(null);
  const register = useCallback((h: Handler | null) => {
    handler.current = h;
  }, []);
  const edit = useCallback((meal: EditableMeal) => handler.current?.(meal), []);
  const value = useMemo(() => ({ register, edit }), [register, edit]);
  return (
    <MealEditContext.Provider value={value}>
      {children}
    </MealEditContext.Provider>
  );
}

export const useMealEdit = () => useContext(MealEditContext);

/** The tappable part of a meal row. */
export function EditMealButton({
  meal,
  label,
  children,
}: {
  meal: EditableMeal;
  label: string;
  children: React.ReactNode;
}) {
  const { edit } = useMealEdit();
  return (
    <button
      type="button"
      aria-label={label}
      className="min-w-0 flex-1 py-3 pl-4 text-left"
      onClick={() => {
        edit(meal);
        window.scrollTo({ top: 0, behavior: "smooth" });
      }}
    >
      {children}
    </button>
  );
}
