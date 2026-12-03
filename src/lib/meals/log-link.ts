// "Log in Forkcast" links: /?log=<what you ate> opens the home screen with the
// line already looked up, so saving it is one tap. Handy from a Claude chat
// or a note. Nothing is saved until the confirm card is.

/** Longer lines are cut off rather than refused. */
export const MAX_LOG_LINK_LENGTH = 500;

/** The meal line from a `log` query value, or null if there isn't one. */
export function readLogParam(value: unknown): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== "string") return null;
  // Line breaks and tabs become spaces; the log box is one line.
  const text = raw.replace(/\s+/g, " ").trim();
  if (!text) return null;
  return text.slice(0, MAX_LOG_LINK_LENGTH).trim();
}

/** A link that opens Forkcast with `text` ready to log (optionally on a day). */
export function logLink(base: string, text: string, day?: string): string {
  const url = new URL("/", base);
  if (day) url.searchParams.set("day", day);
  url.searchParams.set("log", text);
  return url.toString();
}
