-- Strength sessions entered by hand, beside Pilates (the workouts table
-- already keeps 'pilates' and 'strength' apart; the day type groups them).
--
-- note: the user's own words about a session they entered ("legs, 3x10 leg
-- press"), private under RLS and never in a connector answer (rule 3). Only
-- hand-entered sessions carry one; Strava activities never do.
--
-- via: where a hand-entered workout came from, as on meal_logs and skin_logs.
--
-- Exercises, machines and weights come later as their own tables hanging off
-- a workout (docs/spec.md, "Strength details"), so nothing here changes then.

alter table public.workouts
  add column note text check (char_length(note) between 1 and 200),
  add column via text not null default 'app' check (via in ('app', 'connector')),
  add constraint workouts_note_manual check (note is null or source = 'manual');
