// Guides written for one exercise (or a few that are done the same way),
// matched by the exact library name before the general pattern guides in
// exerciseTechnique.ts. GRIZZ 2026-12-25: "Supported Tandem Stance" showed
// crunch steps because it was only matched on its body part (Core).
import type { ExerciseTechnique } from "@/lib/exerciseTechnique";
import { CORE_GUIDES } from "./core";
import type { NamedGuide } from "./define";
import { LEG_GUIDES } from "./legs";
import { PUSH_PULL_GUIDES } from "./pushPull";
import { SHOULDER_ARM_GUIDES } from "./shouldersArms";
import { WHOLE_BODY_GUIDES } from "./wholeBody";

export const NAMED_GUIDES: NamedGuide[] = [
  ...CORE_GUIDES,
  ...LEG_GUIDES,
  ...PUSH_PULL_GUIDES,
  ...SHOULDER_ARM_GUIDES,
  ...WHOLE_BODY_GUIDES,
];

const BY_NAME = new Map<string, ExerciseTechnique>(
  NAMED_GUIDES.flatMap((g) => g.names.map((name) => [name.toLowerCase(), g.technique] as const)),
);

/** The guide written for exactly this exercise, or null. */
export function namedGuide(name: string): ExerciseTechnique | null {
  return BY_NAME.get(name.trim().toLowerCase()) ?? null;
}
