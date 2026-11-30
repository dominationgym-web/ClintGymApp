import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { LiveSession } from "@/types/database";
import { CATCH_UP_LOOKBACK_DAYS, isCatchUpOwed } from "@/lib/catchUpGroups";

/**
 * One person's catch-ups still owed with one trainer (never another
 * trainer's), looked up as far back as the trainer's Catch-ups to book list,
 * so both sides show the same number (GRIZZ 2026-11-30).
 */
export async function fetchCatchUpsOwed(trainerId: string, who: { clientId?: string | null; guestName?: string | null }): Promise<LiveSession[]> {
  if (!who.clientId && !who.guestName?.trim()) return [];
  const from = new Date(Date.now() - CATCH_UP_LOOKBACK_DAYS * 86400000).toISOString();
  let q = supabase
    .from("live_sessions")
    .select("*")
    .eq("trainer_id", trainerId)
    .eq("charge", "makeup")
    .is("makeup_session_id", null)
    .in("status", ["cancelled", "no_show"])
    .gte("starts_at", from);
  q = who.clientId ? q.eq("client_id", who.clientId) : q.is("client_id", null).ilike("guest_name", who.guestName!.trim());
  const { data } = await q.order("starts_at");
  return ((data ?? []) as LiveSession[]).filter(isCatchUpOwed);
}

/** fetchCatchUpsOwed as a hook; null while loading. */
export function useCatchUpsOwed(trainerId: string | null | undefined, clientId?: string | null, guestName?: string | null) {
  const [owed, setOwed] = useState<LiveSession[] | null>(null);
  useEffect(() => {
    let live = true;
    if (!trainerId) return;
    fetchCatchUpsOwed(trainerId, { clientId, guestName }).then((r) => live && setOwed(r));
    return () => {
      live = false;
    };
  }, [trainerId, clientId, guestName]);
  return owed;
}
