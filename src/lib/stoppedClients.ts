import { diaryKey } from "@/lib/calendarRegular";
import type { ClientStop, InvoiceLine, LiveRepeat, LiveSession, SessionInvoice } from "@/types/database";

/** An app client, or a calendar name of someone not in the app. */
export type Who = { clientId: string | null; name: string };

/** One string per person: the client id, or "name:" + their calendar key. */
export const personKey = (clientId: string | null | undefined, name: string | null | undefined) => clientId ?? `name:${diaryKey(name ?? "")}`;

export type MaybeStopped = {
  who: Who;
  key: string;
  /** Changes if their weekly times are stopped again later, so a "still training" answer only counts for now. */
  askId: string;
  /** Sessions of theirs still showing from now on. */
  slots: number;
  invoices: number;
};

type Session = Pick<LiveSession, "client_id" | "guest_name" | "starts_at" | "status" | "away_id" | "created_at">;

const RECENT_MS = 45 * 86400000;

/**
 * People whose weekly times the trainer has all taken off, with nothing booked
 * after that, but whose name or unsent invoice is still around (GRIZZ
 * 2026-12-29: Bianca). The app asks if they've stopped training.
 */
export function maybeStopped(repeats: LiveRepeat[], sessions: Session[], stops: ClientStop[], drafts: SessionInvoice[], now = new Date()): MaybeStopped[] {
  const byPerson = new Map<string, LiveRepeat[]>();
  for (const r of repeats) {
    const k = personKey(r.client_id, r.guest_name);
    byPerson.set(k, [...(byPerson.get(k) ?? []), r]);
  }
  const out: MaybeStopped[] = [];
  for (const [key, theirs] of byPerson) {
    // A weekly time still running: they train.
    if (theirs.some((r) => !r.ended_at)) continue;
    if (stops.some((s) => !s.undone_at && personKey(s.client_id, s.guest_key) === key)) continue;
    const last = theirs.reduce((a, b) => (new Date(b.updated_at) > new Date(a.updated_at) ? b : a));
    const changed = new Date(last.updated_at).getTime();
    if (now.getTime() - changed > RECENT_MS) continue;
    const end = Math.max(now.getTime(), ...theirs.map((r) => new Date(r.ended_at!).getTime()));
    const mine = sessions.filter((s) => s.status !== "removed" && personKey(s.client_id, s.guest_name) === key);
    // Still booked after their weekly times end, or booked again since: they train.
    if (mine.some((s) => s.status === "booked" && new Date(s.starts_at).getTime() >= end)) continue;
    if (mine.some((s) => new Date(s.created_at).getTime() > changed)) continue;
    const slots = mine.filter((s) => new Date(s.starts_at).getTime() > now.getTime() && (s.status === "booked" || (s.status === "cancelled" && !!s.away_id))).length;
    const invoices = drafts.filter((d) => d.status === "draft" && !d.settled && Number(d.total) !== 0 && personKey(d.client_id, d.guest_key ?? d.guest_name) === key).length;
    if (!slots && !invoices) continue;
    out.push({ who: { clientId: last.client_id, name: (last.guest_name ?? "").trim() }, key, askId: `${key}|${last.updated_at}`, slots, invoices });
  }
  return out;
}

/** What happens to one invoice when they stop (0258). */
export type StopInvoiceHow = "trained" | "clear" | "keep";

export type StopInvoice = {
  inv: SessionInvoice;
  now: number;
  /** The total once it only has what they trained. */
  trained: number;
  /** Shared with someone else: only their own sessions come off, no choice. */
  shared: boolean;
  /** What the trainer can pick, best first. Empty: nothing to ask. */
  options: StopInvoiceHow[];
};

/** Their unpaid invoices, and what each would come to if they stop from that moment. */
export function stopInvoices(invoices: SessionInvoice[], who: Who, sessions: Pick<LiveSession, "id" | "status" | "charge">[], fromMs: number): StopInvoice[] {
  const key = personKey(who.clientId, who.name);
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const mine = (l: InvoiceLine) => personKey(l.client_id, l.who) === key;
  // Came off already, comes off now, or cancelled in time and still waiting for its credit.
  const notTrained = (l: InvoiceLine) => {
    const s = byId.get(l.id);
    if (s?.status === "removed" || (s?.status === "cancelled" && s.charge === "credit")) return true;
    return new Date(l.at).getTime() >= fromMs && (s ? s.status === "booked" : l.kind === "booked");
  };
  return invoices
    .filter((inv) => inv.status !== "paid" && !inv.settled)
    .filter((inv) => personKey(inv.client_id, inv.guest_key ?? inv.guest_name) === key || inv.lines.some(mine))
    .map((inv) => {
      const now = Number(inv.total);
      const shared = personKey(inv.client_id, inv.guest_key ?? inv.guest_name) !== key || inv.lines.some((l) => !mine(l));
      const off = inv.lines.filter((l) => l.role === "charge" && mine(l) && notTrained(l)).reduce((t, l) => t + Number(l.amount), 0);
      const trained = now - off;
      const options: StopInvoiceHow[] = shared ? [] : trained === now ? (now === 0 ? [] : ["keep", "clear"]) : trained === 0 ? ["trained", "keep"] : ["trained", "clear", "keep"];
      return { inv, now, trained, shared, options };
    })
    .filter((x) => x.options.length > 0 || x.trained !== x.now)
    .sort((a, b) => a.inv.month.localeCompare(b.inv.month));
}

/** Picked for the trainer when it's plainly right: sessions they won't train come off. Money owed back is always asked. */
export function firstChoice(x: StopInvoice): StopInvoiceHow | null {
  if (x.shared || x.trained !== x.now) return "trained";
  return x.now > 0 ? "keep" : null;
}

/** What the server is told: "keep" only freezes an invoice that would otherwise change. */
export const sendChoice = (x: StopInvoice, how: StopInvoiceHow): StopInvoiceHow => (how === "keep" && x.trained === x.now ? "trained" : how);
