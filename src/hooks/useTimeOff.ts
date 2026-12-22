import { useCallback, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { supabase } from "@/lib/supabase";
import type { TrainerTimeOff } from "@/types/database";

/**
 * The trainer's own blocked-out time and holidays, past ones too, so an old
 * day still shows why it was off. Loaded each time the screen comes back into view.
 */
export function useTimeOff(trainerId: string | null | undefined): { timeOff: TrainerTimeOff[]; reload: () => void } {
  const [timeOff, setTimeOff] = useState<TrainerTimeOff[]>([]);
  const reload = useCallback(() => {
    if (!trainerId) return;
    supabase
      .from("trainer_time_off")
      .select("*")
      .eq("trainer_id", trainerId)
      .is("removed_at", null)
      .order("starts_at", { ascending: false })
      .then(({ data }) => data && setTimeOff([...data].reverse()));
  }, [trainerId]);
  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload])
  );
  return { timeOff, reload };
}
