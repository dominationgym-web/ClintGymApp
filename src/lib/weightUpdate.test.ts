import { describe, expect, it } from "vitest";
import { dayTotals, emptyWeek, TARGET_MARGIN } from "./dietPlan";
import { goalKcal, macroTargets, makeDay, swapItem, swapOptions, type MealPlanSettings } from "./mealPlanMaker";
import { makeWeek } from "./mealWeek";
import { notificationRoute } from "./notificationRoutes";
import { planForWeight, scaleWeek, weightUpdate } from "./weightUpdate";
import type { ClientDietPlan, ClientMealPlan } from "@/types/database";

const client = (kg: number, extra: Record<string, string> = {}) => ({
  sex: "male" as const,
  intake_responses: { weight_kg: String(kg), height_cm: "180", age: "35", activity_level: "Light", ...extra },
});
const settings: MealPlanSettings = { meals: ["07:00", "11:00", "15:00", "19:00"], training: "17:30", goal: "lose", weekly: true, trainDays: [0, 2, 4] };
const targets = macroTargets(goalKcal(Math.round(2055 * 1.375), "lose", null, { sex: "male", bmr: 2055 }), 110, "lose", 180);
const plan: ClientMealPlan = {
  client_id: "c",
  settings,
  targets,
  training_day: makeDay(settings, targets, true, 0),
  rest_day: makeDay(settings, targets, false, 0),
  week: makeWeek(settings, targets, 0, "2026-12-21"),
  variety: 0,
  updated_at: "",
  meals_weight_kg: 110,
};
const own = (over: Partial<ClientDietPlan> = {}): ClientDietPlan => {
  const days = emptyWeek();
  days[0].meals[0].items = [
    { food: "Chicken breast (cooked)", grams: 200 },
    { food: "Olive oil", grams: 10 },
  ];
  return { client_id: "c", weight_kg: 100, height_cm: 180, age: 35, sex: "male", activity: 1.375, adjust_kcal: -300, days, updated_at: "", meals_weight_kg: 110, ...over };
};

describe("weightUpdate", () => {
  it("shows the new BMR, calories and protein once the client is 2 kg away", () => {
    const u = weightUpdate(client(95), plan, null)!;
    expect(u).toMatchObject({ kind: "app", fromKg: 110, toKg: 95, fromBmr: 2055, toBmr: 1905, fromKcal: targets.kcal });
    expect(u.toKcal).toBeLessThan(u.fromKcal);
    expect(u.targets!.kcal).toBe(u.toKcal);
  });
  it("says nothing within 2 kg, both ways", () => {
    expect(weightUpdate(client(108.1), plan, null)).toBeNull();
    expect(weightUpdate(client(108), plan, null)).not.toBeNull();
    expect(weightUpdate(client(112), plan, null)!.toKcal).toBeGreaterThan(targets.kcal);
  });
  it("needs to know the weight the meals were made for", () => {
    expect(weightUpdate(client(95), { ...plan, meals_weight_kg: null }, null)).toBeNull();
    expect(weightUpdate(client(95), null, null)).toBeNull();
  });
  it("keeps the trainer's own deficit", () => {
    const u = weightUpdate(client(95), { ...plan, settings: { ...settings, kcalAdjust: -200 } }, null)!;
    expect(u.toKcal).toBe(Math.round(1905 * 1.375) - 200);
  });
  it("gives no deficit where a doctor or dietitian comes first", () => {
    const c = client(95, { has_health_condition_or_medication: "Yes", health_condition_detail: "diabetes" });
    expect(weightUpdate(c, plan, null)!.toKcal).toBe(Math.round(1905 * 1.375));
  });
  it("never puts the protein up because they got lighter", () => {
    // 110 kg is over a BMI of 30 and 95 kg is under it.
    const t = weightUpdate(client(95), plan, null)!.targets!;
    expect(t.protein).toBe(targets.protein);
    expect(Math.abs(t.protein * 4 + t.carbs * 4 + t.fat * 9 - t.kcal)).toBeLessThanOrEqual(10);
  });
  it("goes by the trainer's own week while it has food in it", () => {
    const u = weightUpdate(client(100), plan, own())!;
    expect(u).toMatchObject({ kind: "own", fromKg: 110, toKg: 100, targets: null });
    expect(u.fromKcal - u.toKcal).toBeCloseTo(138, -1);
    expect(weightUpdate(client(100), plan, own({ days: emptyWeek() }))!.kind).toBe("app");
  });
});

describe("planForWeight", () => {
  it("lands on the new calories every day of the week with the same foods", () => {
    for (const kg of [105, 95, 85]) {
      const u = weightUpdate(client(kg), plan, null)!;
      const next = planForWeight(plan, u.targets!, u.toKg);
      expect(next.meals_weight_kg).toBe(kg);
      const pairs = [[next.training_day, plan.training_day], [next.rest_day, plan.rest_day], ...next.week!.days!.map((d, i) => [d, plan.week!.days![i]])];
      for (const [now, before] of pairs) {
        expect(Math.abs(dayTotals(now).kcal - u.toKcal)).toBeLessThanOrEqual(TARGET_MARGIN);
        expect(now.meals.map((m) => m.items.map((i) => i.food))).toEqual(before.meals.map((m) => m.items.map((i) => i.food)));
        // Protein stays at the new target or a little over, never short.
        expect(dayTotals(now).protein).toBeGreaterThanOrEqual(u.targets!.protein * 0.9);
      }
    }
  });
  it("keeps a food the client swapped in, and their own meal as it is", () => {
    const day = JSON.parse(JSON.stringify(plan.training_day)) as typeof plan.training_day;
    const old = day.meals[0].items[0];
    const inDay = day.meals[0].items.map((i) => i.food);
    const to = swapOptions(old.food).find((f) => !inDay.includes(f.name))!.name;
    day.meals[0].items[0] = swapItem(old, to);
    day.meals[1].own = true;
    const u = weightUpdate(client(95), plan, null)!;
    const next = planForWeight({ ...plan, training_day: day }, u.targets!, 95).training_day;
    expect(next.meals[0].items[0].food).toBe(to);
    expect(next.meals[1]).toEqual(day.meals[1]);
    expect(Math.abs(dayTotals(next).kcal - u.toKcal)).toBeLessThanOrEqual(TARGET_MARGIN);
  });
});

describe("scaleWeek", () => {
  it("moves every amount by the same share and leaves empty days alone", () => {
    const week = scaleWeek(own().days, 0.9);
    expect(week[0].meals[0].items.map((i) => i.grams)).toEqual([180, 9]);
    expect(week[1]).toEqual(emptyWeek()[1]);
  });
});

it("opens the Diet tab from the notification", () => {
  expect(notificationRoute({ type: "weight_change", clientId: "c" }, "trainer")).toEqual({ stack: "trainer", screen: "ClientDetail", clientId: "c", tab: "diet", open: undefined });
});
