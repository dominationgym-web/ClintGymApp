import { supabase } from "@/lib/supabase";
import { normaliseWeek } from "@/lib/dietPlan";
import { planForWeight, weightUpdate } from "@/lib/weightUpdate";
import type { Client, ClientDietPlan, ClientMealPlan } from "@/types/database";

/**
 * Moves the client's meal plan to their latest weight, if it's 1 kg or more
 * from the one the meals were made for. Runs after a weigh-in is saved, and
 * when the plan is opened, for a weight that came in another way (an import, or
 * an older version of the app). Works for the client and their trainer.
 * Returns whether the meals the client sees were made to match a new weight.
 */
export async function mealsFollowWeight(clientId: string): Promise<boolean> {
  try {
    const [c, m, d] = await Promise.all([
      supabase.from("clients").select("*").eq("id", clientId).maybeSingle(),
      supabase.from("client_meal_plans").select("*").eq("client_id", clientId).maybeSingle(),
      supabase.from("client_diet_plans").select("*").eq("client_id", clientId).maybeSingle(),
    ]);
    if (c.error || m.error || d.error || !c.data) return false;
    const client = c.data as Client;
    const plan = m.data as ClientMealPlan | null;
    const coach = d.data as ClientDietPlan | null;
    // The trainer's own diet week is the one the client sees; the database has moved it already.
    const ownWeek = !!coach && normaliseWeek(coach.days).some((x) => x.meals.some((meal) => meal.items.length > 0));
    const ownMatches = ownWeek && coach.weight_kg != null && Number(coach.meals_weight_kg) === Number(coach.weight_kg);
    const change = weightUpdate(client, plan, coach);
    if (!plan || !change) return ownMatches;
    const next = planForWeight(plan, change.targets, change.toKg);
    const { data, error } = await supabase
      .from("client_meal_plans")
      .update({
        targets: next.targets,
        training_day: next.training_day,
        rest_day: next.rest_day,
        week: next.week,
        meals_weight_kg: next.meals_weight_kg,
        updated_at: new Date().toISOString(),
      })
      .eq("client_id", clientId)
      // Only the plan just read: a swap or a new plan saved meanwhile isn't lost.
      .eq("updated_at", plan.updated_at)
      .select("client_id");
    return ownWeek ? ownMatches : !error && !!data?.length;
  } catch {
    // The plan stays as it is and follows the next time it's opened.
    return false;
  }
}
