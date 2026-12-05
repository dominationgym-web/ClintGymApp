// Training experience and the 6-week foundation programs (0086, 0087; GRIZZ
// 2026-10-13). New clients say how much they've trained. For all but
// Advanced the trainer is offered a Beginner or Intermediate foundation
// program for the client's goal, and approving it sends the client a note
// explaining why the first 6 weeks are foundation building.

export type TrainingLevel = "never" | "beginner" | "intermediate" | "advanced";
export type FoundationLevel = "Beginner" | "Intermediate";
export type FoundationGoal = "Bodybuilding" | "Fat loss" | "Strength" | "Fitness";

export const TRAINING_LEVELS: { key: TrainingLevel; label: string; detail: string }[] = [
  { key: "never", label: "Never trained", detail: "I've never followed a training program." },
  { key: "beginner", label: "Beginner", detail: "Less than a year of regular training." },
  { key: "intermediate", label: "Intermediate", detail: "1-3 years of regular training with good form." },
  { key: "advanced", label: "Advanced", detail: "3+ years of consistent, structured training." },
];

export const FOUNDATION_GOALS: FoundationGoal[] = ["Bodybuilding", "Fat loss", "Strength", "Fitness"];

export const levelLabel = (level: TrainingLevel | null | undefined) =>
  TRAINING_LEVELS.find((l) => l.key === level)?.label ?? "Not answered";

/** Never trained and Beginner start on Beginner; Intermediate on Intermediate; Advanced on neither. */
export function foundationLevelFor(level: TrainingLevel | null | undefined): FoundationLevel | null {
  if (level === "never" || level === "beginner") return "Beginner";
  if (level === "intermediate") return "Intermediate";
  return null;
}

/** The goal the client's intake answers point to; fat loss first, then muscle, then strength. */
export function foundationGoalFor(trainingGoals: string | null | undefined): FoundationGoal {
  const goals = (trainingGoals ?? "").toLowerCase();
  // "Lose weight" was the intake answer before 2026-10-19 (now "Lose fat").
  if (goals.includes("lose fat") || goals.includes("lose weight")) return "Fat loss";
  if (goals.includes("gain muscle")) return "Bodybuilding";
  if (goals.includes("get stronger")) return "Strength";
  return "Fitness";
}

export const foundationProgramName = (level: FoundationLevel, goal: FoundationGoal) => `${level} Foundation - ${goal}`;

const LEVEL_PHRASE: Record<TrainingLevel, string> = {
  never: "you're new to training",
  beginner: "you're still early in your training",
  intermediate: "you've trained before",
  advanced: "you're experienced",
};

/** The note the client gets when their trainer approves a foundation program. */
export function foundationMessage(firstName: string, level: TrainingLevel, programName: string): string {
  return [
    `Hi ${firstName}, welcome! Because ${LEVEL_PHRASE[level]}, your first 6 weeks are a foundation program: ${programName}.`,
    "Here's why we start here:",
    "• It starts the slow job of strengthening your tendons, joints and core, which keeps adapting well past these 6 weeks. That's what lets you train hard safely later.",
    "• You learn every movement with good form while the weights are still light.",
    "• It gives me time to get to know you and how your body responds, so your main program fits you properly.",
    "Weeks 1-2: learn the movements. Weeks 3-4: add a set and build. Weeks 5-6: fewer reps and heavier weights.",
    "After 6 weeks we move you onto your main program. Your first workout is waiting on your Training tab. Let's go!",
  ].join("\n\n");
}

// The app suggests a level, the trainer decides (GRIZZ, 2026-12-05: "some
// clients put themselves as beginner when they're intermediate ... the app
// suggests, but trainer decides"). Instead of a label, the intake form asks
// two facts: how long they've trained regularly and which main lifts they can
// do with good form. With whether they're training at the moment, that gives
// the suggestion. clients.training_level starts as the suggestion; once the
// trainer picks a level (training_level_set_at), theirs is the one in force.

export const TRAINING_YEARS = ["Never", "Less than 6 months", "6-12 months", "1-3 years", "3+ years"] as const;
export const MAIN_LIFTS = ["Barbell squat", "Deadlift", "Bench press", "Pull-ups or chin-ups"] as const;
export const NO_LIFTS = "None of these";

const LEVELS: TrainingLevel[] = ["never", "beginner", "intermediate", "advanced"];
const down = (l: TrainingLevel): TrainingLevel => LEVELS[Math.max(1, LEVELS.indexOf(l) - 1)];

export type LevelSuggestion = { level: TrainingLevel; why: string };

/**
 * The level the intake answers point to, and why in a few words. Older
 * clients answered "What's your training experience?" with a label: that
 * label is their suggestion. Null when there's nothing to go on.
 */
export function suggestLevel(answers: Record<string, string> | null | undefined): LevelSuggestion | null {
  if (!answers) return null;
  const years = answers.training_years;
  if (!years) {
    const picked = TRAINING_LEVELS.find((l) => l.label === answers.training_experience);
    return picked ? { level: picked.key, why: `They picked ${picked.label} themselves` } : null;
  }
  if (years === "Never") return { level: "never", why: "Never trained regularly" };
  const lifts = MAIN_LIFTS.filter((l) => (answers.main_lifts ?? "").includes(l)).length;
  const now = answers.currently_training;
  let level: TrainingLevel =
    years === "3+ years" ? "advanced" : years === "1-3 years" ? "intermediate" : "beginner";
  // Years without the lifts to show for it, or lifts learnt fast.
  if (level === "advanced" && lifts < 3) level = "intermediate";
  else if (level === "intermediate" && lifts === 0) level = "beginner";
  else if (years === "6-12 months" && lifts >= 3) level = "intermediate";
  // A long break takes a step off.
  if (now === "No" && (level === "intermediate" || level === "advanced")) level = down(level);
  const why = [
    `Trained ${years === "3+ years" ? "3+ years" : years.toLowerCase()}`,
    `${lifts} of ${MAIN_LIFTS.length} main lifts`,
    ...(now === "No" ? ["not training now"] : now === "Yes" ? ["training now"] : []),
  ].join(" · ");
  return { level, why };
}
