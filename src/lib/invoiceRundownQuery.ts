import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { LiveSession, SessionInvoice } from "@/types/database";
import { rundownMonth } from "@/lib/invoiceRundown";
import { shiftMonth } from "@/lib/liveSessions";

const COLUMNS =
  "id, trainer_id, client_id, guest_name, starts_at, minutes, status, cancelled_by, charge, makeup_for, makeup_session_id, away_id, note, off_to";

export type Rundown = { month: string; sessions: LiveSession[]; catchUps: LiveSession[]; names: Record<string, string> };

/** Midnight on the 1st of "2026-12-01", phone time, as an ISO time for the query. */
const startOf = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m - 1, 1).toISOString();
};

/**
 * Every session of last month for the people on an advance invoice, plus
 * the catch-ups booked for them, all with this invoice's trainer only (never
 * another trainer's). Arrears invoices list their own month, so they need none.
 */
export async function fetchRundown(inv: SessionInvoice): Promise<Rundown | null> {
  if (inv.billing !== "advance") return null;
  const month = rundownMonth(inv);
  const clientIds = [...new Set([inv.client_id, ...inv.lines.map((l) => l.client_id ?? null)].filter((x): x is string => !!x))];
  const guestNames = [...new Set([inv.guest_name, ...inv.lines.filter((l) => !l.client_id).map((l) => l.who ?? null)])]
    .map((n) => (n ?? "").trim().toLowerCase())
    .filter(Boolean);
  const range = (q: ReturnType<typeof base>) => q.gte("starts_at", startOf(month)).lt("starts_at", startOf(shiftMonth(month, 1)));
  const base = () => supabase.from("live_sessions").select(COLUMNS).eq("trainer_id", inv.trainer_id);
  const [apps, guests] = await Promise.all([
    clientIds.length ? range(base().in("client_id", clientIds)) : Promise.resolve({ data: [] }),
    guestNames.length ? range(base().is("client_id", null)) : Promise.resolve({ data: [] }),
  ]);
  const sessions = [
    ...((apps.data ?? []) as LiveSession[]),
    ...((guests.data ?? []) as LiveSession[]).filter((s) => guestNames.includes((s.guest_name ?? "").trim().toLowerCase())),
  ];
  const ids = sessions.map((s) => s.makeup_session_id).filter((x): x is string => !!x);
  const { data: cu } = ids.length ? await supabase.from("live_sessions").select(COLUMNS).eq("trainer_id", inv.trainer_id).in("id", ids) : { data: [] };
  const names: Record<string, string> = {};
  for (const l of inv.lines) if (l.client_id && l.who) names[l.client_id] = l.who;
  return { month, sessions, catchUps: (cu ?? []) as LiveSession[], names };
}

/** fetchRundown as a hook: undefined while loading, null when there's none. */
export function useInvoiceRundown(inv: SessionInvoice | null | undefined, enabled = true) {
  const [rundown, setRundown] = useState<Rundown | null | undefined>(undefined);
  const key = inv ? `${inv.id}-${inv.updated_at}` : "";
  useEffect(() => {
    let live = true;
    setRundown(undefined);
    if (!inv || !enabled) return;
    fetchRundown(inv)
      .then((r) => live && setRundown(r))
      .catch(() => live && setRundown(null));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);
  return rundown;
}
