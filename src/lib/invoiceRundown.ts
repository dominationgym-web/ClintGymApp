import type { InvoiceLine, LiveSession, SessionInvoice } from "@/types/database";
import { dayKey, isAway, monthLabel, sessionMoney, shiftMonth } from "@/lib/liveSessions";

// The 1 on 1 invoice laid out "sum first, tap to open" (GRIZZ 2026-12-05,
// layout 3): the total and a simple sum at the top, then last month's full
// rundown (every cancellation, catch-up, away day and coach day off) and the
// coming month's sessions as headings that open when tapped.

const SHORT_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** "Tue 8" (the month is in the heading). */
const shortDay = (d: string) => {
  const x = new Date(d);
  return `${SHORT_DAYS[x.getDay()]} ${x.getDate()}`;
};
/** "Sat 12 Dec". */
const dayMonth = (d: string) => {
  const x = new Date(d);
  return `${shortDay(d)} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][x.getMonth()]}`;
};

/** Which month the rundown covers: the month before for advance invoices, the invoice month for arrears. */
export function rundownMonth(inv: Pick<SessionInvoice, "month" | "billing">): string {
  return inv.billing === "advance" ? shiftMonth(inv.month, -1) : inv.month;
}

/** True when the line's session is in the invoice month. */
export function inInvoiceMonth(l: Pick<InvoiceLine, "at">, month: string): boolean {
  return dayKey(l.at) >= month && dayKey(l.at) < shiftMonth(month, 1);
}

export type RundownRow = {
  key: string;
  /** "Tue 8", or "Tue 1, Thu 3" for trained sessions next to each other. */
  days: string;
  who: string | null;
  /** Colour of the line's edge. */
  tone: "plain" | "green" | "red" | "blue" | "amber" | "purple" | "teal";
  text: string;
  /** What happened after: "🔁 caught up Sat 12 Dec", "credited". */
  after: string | null;
  /** Credited (negative) or added (positive) on this invoice. */
  amount: number | null;
};

type Session = Pick<
  LiveSession,
  "id" | "client_id" | "guest_name" | "starts_at" | "minutes" | "status" | "cancelled_by" | "charge" | "makeup_for" | "makeup_session_id" | "away_id" | "note" | "off_to"
>;

/**
 * Every session in the rundown month, one row each, in time order. Trained
 * sessions next to each other share a row. Catch-ups show on the session
 * they make up for ("caught up Sat 12 Dec"), not as rows of their own.
 */
export function rundownRows(
  sessions: Session[],
  catchUps: Pick<LiveSession, "id" | "starts_at" | "status">[],
  inv: Pick<SessionInvoice, "lines" | "away">,
  opts: { names?: Record<string, string>; who: "trainer" | "client"; now?: Date } = { who: "trainer" }
): RundownRow[] {
  const now = opts.now ?? new Date();
  const ids = new Set(sessions.map((s) => s.id));
  const catchUpById = new Map(catchUps.map((c) => [c.id, c]));
  const lineById = new Map<string, InvoiceLine>();
  for (const l of inv.lines) if (l.role === "credit" || l.role === "extra" || l.role === "charge") lineById.set(`${l.id}-${l.role}`, l);
  const coachOff = (inv.away ?? []).filter((a) => a.who === "coach");
  const people = new Set(sessions.map((s) => s.client_id ?? (s.guest_name ?? "").trim().toLowerCase()));
  const whoOf = (s: Session) => (people.size > 1 ? (s.client_id ? opts.names?.[s.client_id] : s.guest_name?.trim()) ?? null : null);
  const you = opts.who === "client" ? "You" : "Client";

  const rows: (RundownRow & { at: string; trained: boolean })[] = [];
  for (const s of [...sessions].sort((a, b) => a.starts_at.localeCompare(b.starts_at))) {
    if (s.status === "removed") continue;
    // A catch-up: shown on the session it makes up for, when that's in this month too.
    if (s.makeup_for) {
      if (ids.has(s.makeup_for) || (s.status !== "done" && s.status !== "booked")) continue;
    }
    const over = new Date(s.starts_at).getTime() + s.minutes * 60000 < now.getTime();
    const credit = lineById.get(`${s.id}-credit`);
    const extra = lineById.get(`${s.id}-extra`);
    // On this invoice: money back, or owed on top (charged now, never billed before).
    const added = extra ?? lineById.get(`${s.id}-charge`);
    const amount = credit ? Number(credit.amount) : added ? Number(added.amount) : null;
    // Taken off the invoice that charged it, by hand (0256): not credited again here.
    const off = s.off_to != null;
    const base = { key: s.id, days: shortDay(s.starts_at), who: whoOf(s), at: s.starts_at, amount };

    if (s.status === "done" || s.status === "booked") {
      const trained = s.status === "done" || over;
      rows.push({
        ...base,
        tone: s.makeup_for ? "teal" : "plain",
        text: s.makeup_for ? "🔁 Catch-up session (free)" : trained ? "✅ Trained" : "📅 Booked",
        after: off ? "taken off the invoice" : s.status === "booked" && over && opts.who === "trainer" ? "not marked yet" : null,
        trained: trained && !s.makeup_for && amount === null && !off,
      });
      continue;
    }

    // Missed: why, then what happened after.
    const day = dayKey(s.starts_at);
    const dayOff = s.cancelled_by === "trainer" ? coachOff.find((a) => day >= a.from && day <= a.until) : undefined;
    let tone: RundownRow["tone"];
    let text: string;
    if (isAway(s)) {
      tone = "amber";
      text = (s.note ?? "").startsWith("On hold") ? "🚫 On hold, not paid" : `✈️ ${you === "You" ? "You were" : "Client"} away`;
    } else if (dayOff) {
      tone = "purple";
      text = dayOff.name ? `🌴 ${dayOff.name}, coach off` : "🌴 Coach on holiday";
    } else if (s.cancelled_by === "trainer") {
      tone = "blue";
      text = "🔵 Coach cancelled";
    } else if (s.status === "no_show") {
      tone = s.charge === "credit" ? "green" : "red";
      text = s.charge === "credit" ? "🟢 Didn't come" : "🔴 No-show";
    } else if (s.charge === "charge") {
      tone = "red";
      text = "🔴 Late cancellation";
    } else if (!s.charge) {
      tone = "amber";
      text = "🟠 Cancelled";
    } else {
      tone = "green";
      text = "🟢 Cancelled in time";
    }

    let after: string | null;
    if (off) {
      after = "already taken off";
    } else if (s.charge === "makeup") {
      const c = s.makeup_session_id ? catchUpById.get(s.makeup_session_id) : undefined;
      if (!s.makeup_session_id) after = "🔁 catch-up still to do";
      else if (!c) after = "🔁 catch-up booked";
      else if (c.status === "done" || new Date(c.starts_at).getTime() < now.getTime()) after = `🔁 caught up ${dayMonth(c.starts_at)}`;
      else after = `🔁 catch-up booked ${dayMonth(c.starts_at)}`;
    } else if (s.charge === "credit") {
      after = amount !== null ? null : "credited";
    } else if (s.charge === "charge") {
      after = "charged";
    } else {
      after = opts.who === "trainer" ? "charge or credit still to decide" : null;
    }
    rows.push({ ...base, tone, text, after, trained: false });
  }

  // Trained sessions next to each other share a row ("Tue 1, Thu 3").
  const out: (RundownRow & { trained: boolean })[] = [];
  let prev: (RundownRow & { trained: boolean }) | null = null;
  for (const r of rows) {
    if (prev && prev.trained && r.trained && prev.who === r.who) {
      prev.days = `${prev.days}, ${r.days}`;
      continue;
    }
    const { at: _at, ...row } = r;
    out.push(row);
    prev = row;
  }
  return out.map(({ trained: _t, ...r }) => r);
}

export type InvoiceSum = {
  /** Sessions charged in the invoice month. */
  booked: { count: number; amount: number; each: number | null };
  /** Owed on top for earlier sessions (late, trained alone, not billed yet). */
  added: { count: number; amount: number };
  /** Money back for earlier sessions. */
  credits: { count: number; amount: number; allFrom: string | null };
  catchUps: number;
  /** The trainer's own amounts on this invoice (0256). */
  extras: { label: string; amount: number }[];
  total: number;
};

/** The simple sum: sessions booked, less credits, plus anything added, catch-ups free. */
export function invoiceSum(inv: Pick<SessionInvoice, "lines" | "month" | "total" | "extras">, catchUpsOwed: number): InvoiceSum {
  const money = (n: number) => Math.round(n * 100) / 100;
  const booked = inv.lines.filter((l) => l.role === "charge" && inInvoiceMonth(l, inv.month));
  const added = inv.lines.filter((l) => (l.role === "charge" && !inInvoiceMonth(l, inv.month)) || l.role === "extra");
  const credits = inv.lines.filter((l) => l.role === "credit");
  const fees = [...new Set(booked.map((l) => Number(l.amount)))];
  const months = [...new Set(credits.map((l) => dayKey(l.at).slice(0, 7)))];
  return {
    booked: { count: booked.length, amount: money(booked.reduce((t, l) => t + Number(l.amount), 0)), each: fees.length === 1 ? fees[0] : null },
    added: { count: added.length, amount: money(added.reduce((t, l) => t + Number(l.amount), 0)) },
    credits: {
      count: credits.length,
      amount: money(-credits.reduce((t, l) => t + Number(l.amount), 0)),
      allFrom: months.length === 1 ? monthLabel(`${months[0]}-01`).split(" ")[0] : null,
    },
    catchUps: catchUpsOwed,
    extras: (inv.extras ?? []).map((e) => ({ label: e.label, amount: Number(e.amount) })),
    total: Number(inv.total),
  };
}

/** The sum as lines of words and amounts, the same on screen and in WhatsApp. */
export function sumRows(sum: InvoiceSum, month: string, currency: SessionInvoice["currency"]): { label: string; value: string; credit?: boolean }[] {
  const m = monthLabel(month).split(" ")[0];
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const rows: { label: string; value: string; credit?: boolean }[] = [];
  rows.push({
    label: `${plural(sum.booked.count, `${m} session`)}${sum.booked.each !== null && sum.booked.count > 1 ? ` × ${sessionMoney(sum.booked.each, currency)}` : ""}`,
    value: sessionMoney(sum.booked.amount, currency),
  });
  if (sum.added.count) rows.push({ label: `+ ${plural(sum.added.count, "earlier session")} still owed`, value: sessionMoney(sum.added.amount, currency) });
  if (sum.credits.count)
    rows.push({
      label: `− ${plural(sum.credits.count, "credit")}${sum.credits.allFrom ? ` from ${sum.credits.allFrom}` : ""}`,
      value: `− ${sessionMoney(sum.credits.amount, currency)}`,
      credit: true,
    });
  for (const e of sum.extras)
    rows.push({
      label: `${e.amount < 0 ? "−" : "+"} ${e.label}`,
      value: `${e.amount < 0 ? "− " : ""}${sessionMoney(Math.abs(e.amount), currency)}`,
      credit: e.amount < 0,
    });
  if (sum.catchUps) rows.push({ label: `+ ${plural(sum.catchUps, "catch-up")} to do (free)`, value: sessionMoney(0, currency) });
  return rows;
}

/** "10 booked · 6 changes" for the rundown heading: sessions booked, and how many were missed. */
export function rundownCounts(sessions: Pick<LiveSession, "status" | "makeup_for">[]): { booked: number; changes: number } {
  const real = sessions.filter((s) => s.status !== "removed" && !s.makeup_for);
  return { booked: real.length, changes: real.filter((s) => s.status === "cancelled" || s.status === "no_show").length };
}
