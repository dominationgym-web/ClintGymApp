import { bmr, dailyNeed, dailyTarget, findFood, intakeDetails, lowTargetWarning, normaliseWeek, referralReasons, sumTotals, type DietDay, type DietItem, type DietSex } from "@/lib/dietPlan";
import { adjustedKcal, goalKcal, macroTargets, type MacroTargets, type MealGoal } from "@/lib/mealPlanMaker";
import { readWeek } from "@/lib/mealWeek";
import type { Client, ClientDietPlan, ClientMealPlan } from "@/types/database";

// A client's new weight and their meals (GRIZZ, 2026-12-23). A weigh-in puts
// the new weight on their details by itself (0253), so the BMR and calories
// follow. The meals stay as they are until the trainer taps Update the plan:
// the same foods, with amounts for the new calories.

/** The meals ask to be updated once the weight is this far from the one they were made for. */
export const WEIGHT_STEP_KG = 2;

export type WeightUpdate = {
  /** Which plan the client sees: the app's, or the trainer's own diet week. */
  kind: "app" | "own";
  fromKg: number;
  toKg: number;
  fromBmr: number;
  toBmr: number;
  fromKcal: number;
  toKcal: number;
  /** The app's plan only: the trainer's own week has no protein target. */
  targets: MacroTargets | null;
  fromProtein: number | null;
  /** The new target is too low to use without a dietitian. */
  warning: string | null;
};

type Body = { weight_kg: number; height_cm: number; age: number; sex: DietSex; activity: number };

const hasFood = (days: DietDay[]) => days.some((d) => d.meals.some((m) => m.items.length > 0));

/** The client's details for the app's plan: their own answers first, then the coach's (as in MealPlanMaker). */
function appBody(client: Pick<Client, "intake_responses" | "sex">, coach: ClientDietPlan | null): Body | null {
  const i = intakeDetails(client);
  const weight_kg = i.weight_kg ?? num(coach?.weight_kg);
  const height_cm = i.height_cm ?? num(coach?.height_cm);
  const age = i.age ?? num(coach?.age);
  const sex = i.sex ?? coach?.sex ?? null;
  const coachActivity = num(coach?.activity);
  const activity = i.activity ?? (coachActivity && coachActivity !== 1 ? coachActivity : null);
  return weight_kg && height_cm && age && sex && activity ? { weight_kg, height_cm, age, sex, activity } : null;
}

const num = (v: unknown): number | null => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

/**
 * What a new weight changes in the plan the client sees, or null when the
 * weight is within 2 kg of the one the meals were made for (or something is
 * missing to work it out).
 */
export function weightUpdate(
  client: Pick<Client, "intake_responses" | "sex">,
  plan: ClientMealPlan | null,
  coach: ClientDietPlan | null,
): WeightUpdate | null {
  if (coach && hasFood(normaliseWeek(coach.days))) {
    const from = num(coach.meals_weight_kg);
    const to = num(coach.weight_kg);
    if (!from || !to || !farEnough(from, to)) return null;
    const body = { height_cm: num(coach.height_cm), age: coach.age, sex: coach.sex, activity: Number(coach.activity) };
    const before = { ...body, weight_kg: from };
    const after = { ...body, weight_kg: to };
    const fromBmr = bmr(before);
    const toBmr = bmr(after);
    const fromKcal = dailyTarget({ ...before, adjust_kcal: coach.adjust_kcal });
    const toKcal = dailyTarget({ ...after, adjust_kcal: coach.adjust_kcal });
    if (!fromBmr || !toBmr || !fromKcal || !toKcal || fromKcal <= 0 || toKcal <= 0) return null;
    return {
      kind: "own",
      fromKg: from,
      toKg: to,
      fromBmr,
      toBmr,
      fromKcal,
      toKcal,
      targets: null,
      fromProtein: null,
      warning: lowTargetWarning(toKcal, toBmr, dailyNeed(after), coach.sex),
    };
  }

  if (!plan?.settings?.meals?.length) return null;
  const body = appBody(client, coach);
  const from = num(plan.meals_weight_kg);
  if (!body || !from || !farEnough(from, body.weight_kg)) return null;
  const toBmr = bmr(body);
  const need = dailyNeed(body);
  const fromBmr = bmr({ ...body, weight_kg: from });
  if (!toBmr || !need || !fromBmr) return null;
  // The same rules as making the plan: a doctor or dietitian first means no deficit or surplus.
  const referral = referralReasons(client, body.age).length > 0;
  const chosen: MealGoal = plan.settings.goal ?? "maintain";
  const goal: MealGoal = referral && chosen !== "coach" ? "maintain" : chosen;
  const adjust = referral ? null : (plan.settings.kcalAdjust ?? null);
  const coachKcal = coach ? dailyTarget({ ...coach, activity: Number(coach.activity) }) : null;
  // The coach's own target is gone: nothing to work the new calories out from.
  if (goal === "coach" && !coachKcal) return null;
  const safe = { sex: body.sex, bmr: toBmr };
  const kcal = goal !== "coach" && adjust !== null ? adjustedKcal(need, adjust, safe) : goalKcal(need, goal, coachKcal, safe);
  return {
    kind: "app",
    fromKg: from,
    toKg: body.weight_kg,
    fromBmr,
    toBmr,
    fromKcal: plan.targets.kcal,
    toKcal: kcal,
    targets: weightTargets(kcal, body, goal, from, plan.targets.protein),
    fromProtein: plan.targets.protein,
    warning: lowTargetWarning(kcal, toBmr, need, body.sex),
  };
}

/**
 * The new day's targets. Protein never goes up because someone got lighter:
 * over a BMI of 30 it's worked out on a goal weight (proteinWeight), and
 * dropping under 30 would otherwise jump it to their full weight.
 */
function weightTargets(kcal: number, body: Body, goal: MealGoal, fromKg: number, proteinBefore: number): MacroTargets {
  const t = macroTargets(kcal, body.weight_kg, goal, body.height_cm);
  if (body.weight_kg >= fromKg || t.protein <= proteinBefore) return t;
  return { ...t, protein: proteinBefore, carbs: t.carbs + (t.protein - proteinBefore) };
}

const farEnough = (from: number, to: number) => Math.abs(Math.round((to - from) * 10) / 10) >= WEIGHT_STEP_KG;

/** An amount moved by a share: to 5 g, but small ones (oils, seeds) to the gram, as 5 g steps would jump too far. */
function moveGrams(item: DietItem, share: number): DietItem {
  const grams = item.grams * share;
  return { ...item, grams: Math.max(1, grams < 30 ? Math.round(grams) : Math.round(grams / 5) * 5) };
}

const groupOf = (item: DietItem) => findFood(item.food)?.group;

/**
 * A day of the app's plan with the same foods, their amounts moved to the new
 * targets: the protein foods to the protein, then everything else to the
 * calories. Veg stays as it is (it's the fibre), and so do the meals the
 * client put in themselves.
 */
export function fitDay(day: DietDay, targets: Pick<MacroTargets, "kcal" | "protein">): DietDay {
  const step = (d: DietDay, moves: (i: DietItem) => boolean, key: "kcal" | "protein", least: number, most: number): DietDay => {
    const items = (move: boolean) => d.meals.flatMap((m) => m.items.filter((i) => (!m.own && moves(i)) === move));
    const movable = sumTotals(items(true))[key];
    if (!movable) return d;
    // Kept within limits, however big their own meals are.
    const share = Math.min(most, Math.max(least, (targets[key] - sumTotals(items(false))[key]) / movable));
    return { ...d, meals: d.meals.map((m) => ({ ...m, items: m.items.map((i) => (!m.own && moves(i) ? moveGrams(i, share) : i)) })) };
  };
  const protein = step(day, (i) => groupOf(i) === "Protein", "protein", 0.8, 1.2);
  return step(protein, (i) => groupOf(i) !== "Protein" && groupOf(i) !== "Veg", "kcal", 0.5, 2);
}

/** The app's plan for the new calories: the same foods and week, new amounts. */
export function planForWeight(plan: ClientMealPlan, targets: MacroTargets, weightKg: number): ClientMealPlan {
  const week = readWeek(plan.week);
  return {
    ...plan,
    targets,
    training_day: fitDay(plan.training_day, targets),
    rest_day: fitDay(plan.rest_day, targets),
    week: week ? { startsOn: week.startsOn, days: week.days.map((d) => fitDay(d, targets)) } : plan.week,
    meals_weight_kg: weightKg,
  };
}

/** The trainer's own week with every amount moved by the same share. */
export function scaleWeek(days: DietDay[], share: number): DietDay[] {
  return days.map((d) => ({ ...d, meals: d.meals.map((m) => ({ ...m, items: m.items.map((i) => moveGrams(i, share)) })) }));
}
