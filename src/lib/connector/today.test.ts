import { describe, expect, it } from "vitest";
import { dayTargets, type TargetProfile } from "@/lib/targets/day-type";
import { todayText, todayView } from "./today";

const profile: TargetProfile = {
  units: "imperial",
  protein_rest_g: 100,
  protein_strength_g: 110,
  protein_run_g: 120,
  protein_long_run_g: 130,
  baseline_calories: 2000,
  rest_day_deficit: 300,
  calorie_floor: 1500,
  long_run_distance_m: 16000,
};

const meal = {
  logged_at: "2026-12-03T15:30:00Z",
  input_text: "two eggs on toast",
  items: [],
  calories: 320.4,
  protein_g: 18.26,
  source: "ai",
};

describe("todayView", () => {
  it("shows targets, eaten and what's left", () => {
    const v = todayView({
      date: "2026-12-03",
      today: "2026-12-03",
      targets: dayTargets([], profile),
      meals: [meal],
      timeZone: "America/Los_Angeles",
    });
    expect(v).toMatchObject({
      is_today: true,
      day_type: "rest",
      day_label: "Rest day",
      targets: { protein_g: 100, calories: 1700 },
      eaten: { protein_g: 18.3, calories: 320 },
      remaining: {
        protein_g: { left: 82, past: 0 },
        calories: { left: 1380, past: 0 },
      },
      target_notes: [],
    });
    expect(v.meals).toEqual([
      {
        time: "7:30 AM",
        name: "two eggs on toast",
        calories: 320,
        protein_g: 18.3,
        source: "ai",
      },
    ]);
  });

  it("never includes workout details (rule 3)", () => {
    const targets = dayTargets(
      [{ type: "run", distance_m: 21097, calories_estimate: 1400 }],
      profile,
    );
    expect(targets.reason).toMatch(/13\.1 mi/);
    const v = todayView({
      date: "2026-12-03",
      today: "2026-12-04",
      targets,
      meals: [],
      timeZone: "UTC",
    });
    const json = JSON.stringify(v) + todayText(v);
    // The calorie target (2000 + 700) is fine; distances and Strava's estimate aren't.
    expect(json).not.toMatch(/\bmi\b|\bkm\b|21097|1400|13\.1/);
    expect(v.day_type).toBe("long_run");
    expect(v.is_today).toBe(false);
    expect(v.target_notes).toEqual(["Calories include extra for today's run."]);
  });

  it("explains guardrail changes and a missing calorie target", () => {
    const floor = dayTargets([], { ...profile, rest_day_deficit: 900 });
    expect(
      todayView({
        date: "2026-12-03",
        today: "2026-12-03",
        targets: floor,
        meals: [],
        timeZone: "UTC",
      }).target_notes,
    ).toEqual(["Calories set to the calorie floor."]);

    const slow = dayTargets([], profile, { lossCorrection: 200 });
    expect(
      todayView({
        date: "2026-12-03",
        today: "2026-12-03",
        targets: slow,
        meals: [],
        timeZone: "UTC",
      }).target_notes,
    ).toEqual(["Calories raised because weight is dropping quickly."]);

    const none = todayView({
      date: "2026-12-03",
      today: "2026-12-03",
      targets: dayTargets([], { ...profile, baseline_calories: null }),
      meals: [meal],
      timeZone: "UTC",
    });
    expect(none.remaining.calories).toBeNull();
    expect(todayText(none)).toContain("320 eaten (no target yet)");
  });

  it("shows being past a target neutrally", () => {
    const v = todayView({
      date: "2026-12-03",
      today: "2026-12-03",
      targets: dayTargets([], profile),
      meals: [{ ...meal, calories: 1800, protein_g: 120 }],
      timeZone: "UTC",
    });
    expect(v.remaining.calories).toEqual({ left: 0, past: 100 });
    const text = todayText(v);
    expect(text).toContain("Calories: 1800 of 1700 (+100)");
    expect(text).toContain("Protein: 120 of 100 g (+20)");
  });
});
