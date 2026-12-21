import "server-only";
import { isLoggableDate, MAX_DAYS_BACK } from "@/lib/meals/days";
import type { DbClient } from "@/lib/supabase/server";
import { localDate } from "@/lib/targets/targets";
import { localClock, timeZoneSchema } from "@/lib/time/time-zone";
import { misdatedMeals, moveMeals, saveTimeZone } from "@/server/time-zone";
import { throwIfDbError, ToolError, type ToolAnswer } from "./run-tool";

async function profileTimeZone(db: DbClient, userId: string) {
  const { data, error: profileError } = await db
    .from("profiles")
    .select("timezone, timezone_auto")
    .eq("user_id", userId)
    .maybeSingle();
  throwIfDbError(profileError);
  if (!data)
    throw new ToolError("Forkcast couldn't find your profile.", "no_profile");
  return data;
}

const clockText = (tz: string) =>
  `${tz} (it's ${localClock(new Date(), tz)} there, ${localDate(new Date(), tz)})`;

/**
 * Sets the time zone that decides which day logs belong to. The phone stops
 * overriding it (as when chosen on /account). Lists last week's meals that
 * fall on another day in the new zone, for move_meal.
 */
export async function setTimeZoneTool(
  db: DbClient,
  userId: string,
  input: { time_zone: string },
): Promise<ToolAnswer> {
  const parsed = timeZoneSchema.safeParse(input.time_zone);
  if (!parsed.success)
    throw new ToolError(
      `"${input.time_zone}" isn't a time zone Forkcast knows. Use an IANA name like America/Los_Angeles.`,
      "bad_time_zone",
    );
  const tz = parsed.data;
  const before = await profileTimeZone(db, userId);
  if (before.timezone !== tz || before.timezone_auto)
    await saveTimeZone(userId, tz, false);
  const misdated = await misdatedMeals(userId, tz);
  const lines = [
    before.timezone === tz
      ? `Time zone stays ${clockText(tz)}.`
      : `Time zone set to ${clockText(tz)} (was ${before.timezone}).`,
  ];
  if (misdated.length) {
    lines.push(
      `${misdated.length === 1 ? "1 meal" : `${misdated.length} meals`} from the last ${MAX_DAYS_BACK} days ${misdated.length === 1 ? "falls" : "fall"} on another day in this time zone. Ask the user, then move them with move_meal:`,
      ...misdated.map(
        (m) =>
          `${m.id}: ${m.name}, eaten ${localClock(new Date(m.at), tz)} on ${m.to}, filed under ${m.from}`,
      ),
    );
  }
  return {
    data: {
      time_zone: tz,
      previous: before.timezone,
      local_time: localClock(new Date(), tz),
      misdated_meals: misdated,
    },
    text: lines.join("\n"),
  };
}

/** Moves meals to other days (same time of day), e.g. a dinner filed under the next day. */
export async function moveMealTool(
  db: DbClient,
  userId: string,
  input: { meals: { id: string; day: string }[] },
): Promise<ToolAnswer> {
  const { timezone } = await profileTimeZone(db, userId);
  const today = localDate(new Date(), timezone);
  const bad = input.meals.find((m) => !isLoggableDate(m.day, today));
  if (bad)
    throw new ToolError(
      `Pick days from the last ${MAX_DAYS_BACK} days (YYYY-MM-DD). Today is ${today}.`,
      "bad_day",
    );
  const { moved, missing } = await moveMeals(userId, timezone, input.meals);
  if (!moved.length)
    throw new ToolError(
      "Nothing moved: those meals aren't there. Check recent_logs.",
      "not_found",
    );
  const days = new Map(input.meals.map((m) => [m.id, m.day]));
  return {
    data: { moved: moved.map((id) => ({ id, day: days.get(id) })), missing },
    text: [
      `Moved ${moved.length} meal${moved.length === 1 ? "" : "s"}: ${moved.map((id) => `${id} → ${days.get(id)}`).join(", ")}.`,
      ...(missing.length ? [`Not found: ${missing.join(", ")}.`] : []),
    ].join(" "),
  };
}
