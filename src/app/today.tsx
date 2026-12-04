import { redirect } from "next/navigation";
import Link from "next/link";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { targetsForDate } from "@/server/day-targets";
import { lastWeekReview } from "@/server/review";
import { isMonday } from "@/lib/review/weekly";
import { readLogParam } from "@/lib/meals/log-link";
import { mealName } from "@/lib/meals/meal-name";
import { WeeklyReviewCard } from "./review/weekly-review-card";
import { weightSummary } from "@/server/weight";
import { stravaStatus } from "@/server/strava";
import { stravaConfigured } from "@/server/strava/client";
import { TrainingCard } from "./strava/training-card";
import { kgToLb } from "@/lib/weight/trend";
import { WeightCard, type WeightView } from "./weight/weight-card";
import { suggestedSavedMeals } from "@/server/saved-meals";
import { picturesForMeals } from "@/server/meal-pictures";
import { MealPicture } from "@/components/meal-picture";
import { localDate, remaining, sumMacros } from "@/lib/targets/targets";
import {
  dayFiber,
  fiberLabel,
  fiberProgress,
  incompleteNote,
  mealFiber,
  type DayFiber,
} from "@/lib/meals/fiber";
import {
  addDays,
  dayLabel,
  isLoggableDate,
  MAX_DAYS_BACK,
} from "@/lib/meals/days";
import { LogMeal } from "./log/log-meal";
import { EditMealButton, MealEditProvider } from "./log/meal-edit";
import { deleteMealLog } from "./meals/actions";

type MealRow = {
  id: string;
  logged_at: string;
  input_text: string | null;
  items: unknown;
  calories: number;
  protein_g: number;
  local_date: string;
  source: string;
  via: string;
  saved_meal_id: string | null;
  nutrients: unknown;
};

// The log box, today's remaining targets and today's meals. Reads cookies, so render it inside
// <Suspense>.
export type HomeSearchParams = Promise<{
  strava?: string | string[];
  /** A past day to show (YYYY-MM-DD), up to MAX_DAYS_BACK days ago. */
  day?: string | string[];
  /** A meal line to look up right away ("Log in Forkcast" links). */
  log?: string | string[];
}>;

export async function Today({
  searchParams,
}: {
  searchParams: HomeSearchParams;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  // Everything below reads the user's own rows through RLS (no service role).
  const supabase = await createClient();
  const { data: profile } = await supabase
    .from("profiles")
    .select(
      "timezone, units, is_demo, protein_rest_g, protein_strength_g, protein_run_g, protein_long_run_g, baseline_calories, rest_day_deficit, calorie_floor, long_run_distance_m, max_loss_lb_per_week, fiber_target_g",
    )
    .eq("user_id", user.id)
    .maybeSingle();

  if (!profile) return <TodaySkeleton />;

  const today = localDate(new Date(), profile.timezone);
  const params = await searchParams;
  const date = isLoggableDate(params.day, today) ? params.day : today;
  const isToday = date === today;
  const weight = await weightSummary(
    user.id,
    today,
    Number(profile.max_loss_lb_per_week),
  );
  const targetProfile = {
    ...profile,
    units:
      profile.units === "metric" ? ("metric" as const) : ("imperial" as const),
    long_run_distance_m: Number(profile.long_run_distance_m),
  };
  const adjustments = {
    estimatedBaseline: weight.maintenance,
    lossCorrection: weight.lossCorrection,
  };
  // Mondays: last week's review on the home screen (no notification).
  const showReview = isToday && isMonday(today);
  const [
    review,
    { data: meals },
    recent,
    targets,
    strava,
    { data: pilates },
    { data: manualRuns },
  ] = await Promise.all([
    showReview
      ? lastWeekReview(
          user.id,
          today,
          targetProfile,
          adjustments,
          profile.fiber_target_g,
        )
      : null,
    supabase
      .from("meal_logs")
      .select(
        "id, logged_at, input_text, items, calories, protein_g, local_date, source, via, saved_meal_id, nutrients",
      )
      .eq("user_id", user.id)
      .eq("local_date", date)
      .order("logged_at", { ascending: true }),
    suggestedSavedMeals(user.id, profile.timezone),
    targetsForDate(user.id, date, targetProfile, adjustments),
    stravaStatus(user.id),
    supabase
      .from("workouts")
      .select("id")
      .eq("user_id", user.id)
      .eq("local_date", date)
      .eq("type", "pilates")
      .eq("source", "manual")
      .limit(1),
    supabase
      .from("workouts")
      .select("id, distance_m")
      .eq("user_id", user.id)
      .eq("local_date", date)
      .eq("type", "run")
      .eq("source", "manual")
      .order("started_at", { ascending: true }),
  ]);

  const rows = meals ?? [];
  const eaten = sumMacros(rows);
  const fiber = dayFiber(rows);
  // Saved-meal pictures (issue #31) for the chips and the meal list, signed
  // in one batch.
  const pictures = await picturesForMeals([
    ...recent.map((m) => m.id),
    ...rows.flatMap((r) => (r.saved_meal_id ? [r.saved_meal_id] : [])),
  ]);

  return (
    <MealEditProvider>
      {profile.is_demo ? (
        <p className="-mt-2 rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">
          Demo account. All meals, runs and weigh-ins are made up.
        </p>
      ) : null}
      <DayNav date={date} today={today} />
      <LogMeal
        key={date}
        date={date}
        today={today}
        prefill={readLogParam(params.log)}
        timeZone={profile.timezone}
        userId={user.id}
        recent={recent.map((m) => ({
          id: m.id,
          name: m.name,
          nickname: m.nickname,
          calories: m.calories,
          protein_g: m.protein_g,
          items: m.items,
          recipeId: m.recipeId,
          picture: pictures.get(m.id) ?? null,
        }))}
      />

      {review ? <WeeklyReviewCard review={review} /> : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{dayLabel(date, today)}</CardTitle>
          <p className="text-sm text-muted-foreground">{targets.reason}</p>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-4">
          <RemainingStat
            label="Protein"
            target={targets.protein_g}
            eaten={eaten.protein_g}
            unit="g"
          />
          {targets.calories === null ? (
            <div>
              <p className="text-sm text-muted-foreground">Calories</p>
              <p className="text-2xl font-semibold tabular-nums">
                {Math.round(eaten.calories)}
              </p>
              <p className="text-xs text-muted-foreground">
                eaten · target after a few weeks of logs
              </p>
            </div>
          ) : (
            <RemainingStat
              label="Calories"
              target={targets.calories}
              eaten={eaten.calories}
            />
          )}
          <FiberStat target={profile.fiber_target_g} fiber={fiber} />
        </CardContent>
      </Card>

      <MealList
        meals={rows}
        pictures={pictures}
        timeZone={profile.timezone}
        isToday={isToday}
      />

      <TrainingCard
        stravaAvailable={stravaConfigured() && !profile.is_demo}
        connected={strava.connected}
        lastSyncedAt={strava.lastSyncedAt}
        pilatesToday={(pilates ?? []).length > 0}
        runsToday={(manualRuns ?? []).map((r) => ({
          id: r.id,
          distance_m: Number(r.distance_m ?? 0),
        }))}
        distanceUnit={profile.units === "metric" ? "km" : "mi"}
        date={date}
        isToday={isToday}
        result={typeof params.strava === "string" ? params.strava : null}
      />

      <WeightCard
        view={weightView(
          weight,
          profile.units === "metric" ? "kg" : "lb",
          profile.timezone,
        )}
      />
    </MealEditProvider>
  );
}

/** ‹ Yesterday › — moves between today and the last week. */
function DayNav({ date, today }: { date: string; today: string }) {
  const earliest = addDays(today, -MAX_DAYS_BACK);
  const href = (d: string) => (d === today ? "/" : `/?day=${d}`);
  const arrow =
    "flex size-11 items-center justify-center rounded-md text-muted-foreground hover:bg-accent";
  return (
    <nav aria-label="Day" className="-my-2 flex items-center justify-between">
      {date > earliest ? (
        <Link
          href={href(addDays(date, -1))}
          className={arrow}
          aria-label="Previous day"
        >
          <ChevronLeft className="size-5" />
        </Link>
      ) : (
        <span className="size-11" />
      )}
      <div className="flex flex-col items-center">
        <p className="text-sm font-medium">{dayLabel(date, today)}</p>
        {date !== today ? (
          <Link href="/" className="text-xs text-muted-foreground underline">
            Back to today
          </Link>
        ) : null}
      </div>
      {date < today ? (
        <Link
          href={href(addDays(date, 1))}
          className={arrow}
          aria-label="Next day"
        >
          <ChevronRight className="size-5" />
        </Link>
      ) : (
        <span className="size-11" />
      )}
    </nav>
  );
}

function RemainingStat({
  label,
  target,
  eaten,
  unit = "",
}: {
  label: string;
  target: number;
  eaten: number;
  unit?: string;
}) {
  const { left, past } = remaining(target, eaten);
  return (
    <div>
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="text-2xl font-semibold tabular-nums">
        {left}
        {unit} <span className="text-base font-normal">left</span>
      </p>
      <p className="text-xs text-muted-foreground tabular-nums">
        {past > 0
          ? `+${past}${unit} past ${target}${unit}`
          : `of ${target}${unit}`}
      </p>
    </div>
  );
}

/**
 * Fiber, full width under protein and calories: the goal is the same every
 * day, so a bar shows the day filling up. Neutral when past it (rule 7).
 */
function FiberStat({ target, fiber }: { target: number; fiber: DayFiber }) {
  const { left, past } = remaining(target, fiber.eaten);
  const eaten = Math.round(fiber.eaten);
  const note = incompleteNote(fiber.incomplete);
  return (
    <div className="col-span-2 flex flex-col gap-2 border-t pt-4">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">Fiber</p>
          <p className="text-2xl font-semibold tabular-nums">
            {left > 0 ? (
              <>
                {left}g <span className="text-base font-normal">left</span>
              </>
            ) : (
              <>
                {eaten}g{" "}
                <span className="text-base font-normal">goal reached</span>
              </>
            )}
          </p>
        </div>
        <p className="pb-1 text-xs text-muted-foreground tabular-nums">
          {past > 0 ? `+${past}g past ${target}g` : `${eaten} of ${target}g`}
        </p>
      </div>
      <div
        role="progressbar"
        aria-label="Fiber"
        aria-valuemin={0}
        aria-valuemax={target}
        aria-valuenow={Math.min(eaten, target)}
        aria-valuetext={`${eaten} of ${target} grams`}
        className="h-2 overflow-hidden rounded-full bg-muted"
      >
        <div
          className="h-full rounded-full bg-primary transition-[width]"
          style={{ width: `${fiberProgress(fiber.eaten, target) * 100}%` }}
        />
      </div>
      {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
    </div>
  );
}

function MealList({
  meals,
  pictures,
  timeZone,
  isToday,
}: {
  meals: MealRow[];
  pictures: Map<string, string>;
  timeZone: string;
  isToday: boolean;
}) {
  if (meals.length === 0) {
    return (
      <p className="text-center text-sm text-muted-foreground">
        {isToday ? "Nothing logged yet today." : "Nothing logged this day."}
      </p>
    );
  }

  const time = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  });

  return (
    <section aria-label="Meals">
      <ul className="divide-y rounded-xl border">
        {meals.map((meal) => {
          const name = mealName(meal);
          const fiber = fiberLabel(mealFiber(meal.nutrients));
          const picture = meal.saved_meal_id
            ? pictures.get(meal.saved_meal_id)
            : undefined;
          return (
            <li key={meal.id} className="flex items-center gap-3 pr-1">
              <EditMealButton
                label={`Edit ${name}`}
                meal={{
                  id: meal.id,
                  inputText: meal.input_text,
                  items: meal.items,
                  localDate: meal.local_date,
                  source:
                    meal.source === "ai" || meal.source === "cache"
                      ? meal.source
                      : "manual",
                }}
              >
                <span className="flex items-center gap-3">
                  {picture ? <MealPicture src={picture} size="md" /> : null}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">
                      {name}
                    </span>
                    <span className="block text-xs text-muted-foreground tabular-nums">
                      {time.format(new Date(meal.logged_at))} ·{" "}
                      {Math.round(Number(meal.calories))} kcal ·{" "}
                      {round1(Number(meal.protein_g))}g protein
                      {fiber ? ` · ${fiber}` : null}
                      {meal.via === "connector" ? " · from Claude" : null}
                      {meal.source === "label" ? " · label numbers" : null}
                    </span>
                  </span>
                </span>
              </EditMealButton>
              <form action={deleteMealLog.bind(null, meal.id)}>
                <Button
                  type="submit"
                  variant="ghost"
                  size="icon"
                  className="size-11 text-muted-foreground"
                  aria-label={`Remove ${name}`}
                >
                  <X />
                </Button>
              </form>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const round1 = (x: number) => Math.round(x * 10) / 10;

export function TodaySkeleton() {
  return (
    <>
      <Input
        aria-label="What did you eat?"
        placeholder="What did you eat?"
        disabled
      />
      <Card aria-busy="true">
        <CardHeader>
          <CardTitle className="text-base">Today</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-4">
          {["Protein", "Calories"].map((label) => (
            <div key={label}>
              <p className="text-sm text-muted-foreground">{label}</p>
              <p className="text-2xl font-semibold">—</p>
            </div>
          ))}
          <div className="col-span-2 flex flex-col gap-2 border-t pt-4">
            <p className="text-sm text-muted-foreground">Fiber</p>
            <p className="text-2xl font-semibold">—</p>
            <div className="h-2 rounded-full bg-muted" />
          </div>
        </CardContent>
      </Card>
    </>
  );
}

const STALE_WEIGH_IN_DAYS = 14;

function weightView(
  weight: Awaited<ReturnType<typeof weightSummary>>,
  unit: "lb" | "kg",
  timeZone: string,
): WeightView {
  const convert = (kg: number) => (unit === "lb" ? kgToLb(kg) : kg);
  const trend = weight.trend;
  const stale =
    trend &&
    Date.now() - trend.lastWeighIn.getTime() > STALE_WEIGH_IN_DAYS * 86_400_000;
  return {
    unit,
    trend: trend ? convert(trend.kg) : null,
    perWeek: trend ? convert(trend.kgPerWeek) : null,
    lastWeighInLabel: stale
      ? new Intl.DateTimeFormat("en-US", {
          timeZone,
          month: "short",
          day: "numeric",
        }).format(trend.lastWeighIn)
      : null,
    maintenance: weight.maintenance,
    underFueling: weight.underFueling,
  };
}
