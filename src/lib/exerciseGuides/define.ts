import type { ExerciseTechnique } from "@/lib/exerciseTechnique";

export type NamedGuide = { names: string[]; technique: ExerciseTechnique };

/** A guide for the named library exercises (names exactly as in the exercises table). */
export function guide(
  names: string[],
  pattern: string,
  feel: string,
  steps: string[],
  tips: string[],
  adapt: string[],
): NamedGuide {
  return { names, technique: { pattern, feel, steps, tips, adapt } };
}

/** The same, without "the weight is too heavy": balance, cardio, bodyweight drills and moves that are meant to be fast. */
export function drill(...args: Parameters<typeof guide>): NamedGuide {
  const g = guide(...args);
  return { ...g, technique: { ...g.technique, noWeightRule: true } };
}
