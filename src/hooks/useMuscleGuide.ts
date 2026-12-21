import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import { todayIso } from "@/lib/dates";
import { wantsMuscleGuide } from "@/lib/muscleYear";

/** Whether this client's Nutrition shows the muscle building guide (see wantsMuscleGuide). */
export function useMuscleGuide(enabled: boolean): boolean {
  const { client } = useAuth();
  const [show, setShow] = useState(() => wantsMuscleGuide({ goals: client?.goals }));
  useEffect(() => {
    if (!enabled || !client) return;
    let live = true;
    (async () => {
      const [plan, workout] = await Promise.all([
        supabase.from("client_meal_plans").select("settings").eq("client_id", client.id).maybeSingle(),
        supabase
          .from("client_calendar_workouts")
          .select("program_id")
          .eq("client_id", client.id)
          .lte("workout_date", todayIso())
          .order("workout_date", { ascending: false })
          .limit(1),
      ]);
      const programId = (workout.data?.[0] as { program_id?: string } | undefined)?.program_id;
      const program = programId ? await supabase.from("programs").select("name").eq("id", programId).maybeSingle() : null;
      if (!live) return;
      setShow(
        wantsMuscleGuide({
          goals: client.goals,
          mealGoal: (plan.data?.settings as { goal?: string } | null)?.goal ?? null,
          programName: (program?.data as { name?: string } | null)?.name ?? null,
        }),
      );
    })();
    return () => {
      live = false;
    };
  }, [enabled, client]);
  return show;
}
