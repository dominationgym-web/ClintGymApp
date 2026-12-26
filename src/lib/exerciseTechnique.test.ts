import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import library from "./__fixtures__/exerciseLibrary.json";
import { NAMED_GUIDES } from "./exerciseGuides";
import { ALL_TECHNIQUES, techniqueFor } from "./exerciseTechnique";

// The live exercise library on 2026-12-25 (name, body part). Add new
// exercises here when a migration adds them, so their guide gets checked.
const EXERCISES = library as [string, string][];

const pattern = (name: string, category: string) => techniqueFor(name, category)?.pattern;

describe("exercise technique guides", () => {
  // GRIZZ 2026-12-25: Supported Tandem Stance showed crunch steps, because
  // exercises nobody wrote a guide for borrowed one from their body part.
  it("gives every exercise in the library a guide for its own movement", () => {
    const missing = EXERCISES.filter(([name, category]) => {
      const t = techniqueFor(name, category);
      return !t || t.general;
    });
    expect(missing).toEqual([]);
  });

  it("knows every exercise the built-in programs use", () => {
    const dir = "supabase/migrations";
    const known = new Set(EXERCISES.map(([name]) => name.toLowerCase()));
    const used = new Set<string>();
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql"))) {
      // Program rows: (week, day, order, 'Name', sets, 'reps', rest, 'exercise')
      for (const m of readFileSync(`${dir}/${file}`, "utf8").matchAll(/\(\d+, \d+, \d+, '((?:[^']|'')+)', \d+, '[^']*', \d+, 'exercise'/g)) {
        used.add(m[1].replace(/''/g, "'"));
      }
    }
    expect(used.size).toBeGreaterThan(20);
    expect([...used].filter((name) => !known.has(name.toLowerCase()))).toEqual([]);
  });

  it("writes each named guide once, for an exercise that exists", () => {
    const known = new Set(EXERCISES.map(([name]) => name));
    const names = NAMED_GUIDES.flatMap((g) => g.names);
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
    // "Ski Erg" is how the cardio blocks spell SkiErg.
    expect(names.filter((n) => !known.has(n) && n !== "Ski Erg")).toEqual([]);
  });

  it("explains the balance exercises as balance, never as crunches", () => {
    for (const name of ["Supported Tandem Stance", "Supported Tandem Walk", "Supported Single-Leg Balance", "Supported Multidirectional Stepping"]) {
      const t = techniqueFor(name, "Core");
      expect(t?.pattern).toMatch(/^Balance/);
      expect(JSON.stringify(t)).not.toMatch(/crunch|sit-up|treadmill/i);
    }
  });

  it("doesn't mistake part of a word for a movement", () => {
    expect(techniqueFor("Medicine Ball Side Throw", "Core")?.general).toBe(true);
    expect(techniqueFor("Monster Walk", "Glutes")?.pattern).toBe("Glutes exercise");
    expect(pattern("Cable Rear Delt Fly", "Shoulders")).toBe("Cable rear shoulder fly");
  });

  it("picks the right movement for exercises that could be confused", () => {
    expect(pattern("Horizontal Leg Press Calf Press", "Calves")).toBe("Calf press");
    expect(pattern("Seated Leg Curl", "Hamstrings")).toBe("Seated leg curl");
    expect(pattern("Barbell Spinal Jefferson Curl", "Mobility")).toBe("Jefferson curl");
    expect(pattern("Dumbbell Wrist Curl", "Forearms & Grip")).toBe("Wrist curl");
    expect(pattern("Snatch Grip Deadlift", "Full Body")).toBe("Wide-grip deadlift");
    expect(pattern("Tricep Kickback", "Triceps")).toBe("Triceps kickback");
    expect(pattern("Cable Kickback", "Glutes")).toBe("Glute kickback");
    expect(pattern("Dumbbell Seated Overhead Press", "Overhead Press")).toBe("Seated shoulder press");
    expect(pattern("Incline Dumbbell Press", "Push")).toBe("Incline chest press");
    expect(pattern("Close-Grip Lat Pulldown", "Pull")).toBe("Lat pulldown");
    expect(pattern("Close-Grip Bench Press", "Triceps")).toBe("Close-grip press");
    expect(pattern("Reverse Pec Deck", "Shoulders")).toBe("Machine rear shoulder fly");
    expect(pattern("Single-Leg Romanian Deadlift", "Posterior Chain")).toBe("Single-leg Romanian deadlift");
    expect(pattern("Rowing Machine Steady State", "Cardio")).toBe("Rowing machine");
    expect(pattern("Seated Cable Row", "Pull")).toBe("Row");
  });
  it("gives the fight conditioning moves their own steps", () => {
    const steps = (name: string, category: string) => techniqueFor(name, category)?.steps[0] ?? "";
    expect(steps("Bird Dog", "Core")).toMatch(/all fours/);
    expect(steps("Dead Bug", "Core")).toMatch(/on your back/);
    expect(steps("Neck Curl", "Neck")).toMatch(/on your back/);
    expect(steps("Neck Extension", "Neck")).toMatch(/face down/);
    expect(pattern("Shadow Boxing", "Cardio")).toBe("Shadow boxing");
    expect(pattern("Battle Ropes", "Cardio")).toBe("Battle ropes");
    expect(pattern("Jump Rope", "Cardio")).toBe("Skipping");
  });

  it("says only the body part for a trainer's own exercise", () => {
    expect(pattern("Grizz special", "Biceps")).toBe("Biceps exercise");
    expect(techniqueFor("Grizz special", null)).toBeNull();
  });

  it("keeps every guide short and complete", () => {
    for (const t of ALL_TECHNIQUES) {
      expect(t.steps.length).toBeGreaterThanOrEqual(3);
      expect(t.steps.length).toBeLessThanOrEqual(4);
      expect(t.tips.length).toBeGreaterThan(0);
      expect(t.adapt.length).toBeGreaterThan(0);
    }
  });

  it("never recommends oats or hack squats", () => {
    const text = JSON.stringify(ALL_TECHNIQUES).toLowerCase();
    expect(text).not.toContain("oat");
    expect(text).not.toContain("hack");
  });
});

describe("muscle not weight reminder", () => {
  it("uses GRIZZ's rule", async () => {
    const { MUSCLE_NOT_WEIGHT } = await import("./exerciseTechnique");
    expect(MUSCLE_NOT_WEIGHT).toContain("swing, jerk or bounce");
    expect(MUSCLE_NOT_WEIGHT).toContain("Focus on the muscle, not the weight.");
  });
});
