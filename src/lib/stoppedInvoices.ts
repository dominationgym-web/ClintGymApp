import { diaryKey } from "@/lib/calendarRegular";
import type { ClientStop, LiveSession, SessionInvoice } from "@/types/database";

type Session = Pick<LiveSession, "client_id" | "guest_name" | "starts_at" | "status">;

/** One string per person: the client id, or "name:" + their calendar key. */
const keyOf = (clientId: string | null | undefined, name: string | null | undefined) => clientId ?? `name:${diaryKey(name ?? "")}`;

/** Stopped training (0207), and hasn't trained or been booked since. */
function hasStopped(key: string, stops: ClientStop[], sessions: Session[]): boolean {
  const from = stops
    .filter((s) => !s.undone_at && (s.client_id ?? `name:${s.guest_key}`) === key)
    .map((s) => new Date(s.from_at).getTime())
    .sort((a, b) => b - a)[0];
  if (from === undefined) return false;
  return !sessions.some(
    (s) => (s.status === "booked" || s.status === "done") && new Date(s.starts_at).getTime() >= from && keyOf(s.client_id, s.guest_name) === key
  );
}

/**
 * A draft with nothing to charge, for people who have all stopped training:
 * it doesn't belong in the invoice list (GRIZZ 2026-12-28). One that still
 * has sessions to pay for stays, and so does anything sent or paid.
 */
export function isStoppedDraft(inv: SessionInvoice, stops: ClientStop[], sessions: Session[]): boolean {
  // The trainer already said what happens to it (0258): cleared leaves the list, kept stays.
  if (inv.status === "draft" && inv.settled === "clear" && Number(inv.total) === 0) return true;
  if (inv.status !== "draft" || Number(inv.total) > 0 || inv.lines.some((l) => l.role === "charge" || l.role === "extra")) return false;
  const people = new Set([keyOf(inv.client_id, inv.guest_key ?? inv.guest_name), ...inv.lines.map((l) => keyOf(l.client_id, l.who))]);
  return [...people].every((k) => hasStopped(k, stops, sessions));
}
