import { dayKey, sessionKind, withoutReplaced } from "@/lib/liveSessions";
import type { LiveSession, SessionKind } from "@/types/database";

// What the trainer made from 1 on 1 sessions, day by day and week by week
// (GRIZZ, 2026-11-01: "at the end of every day the app shows what the trainer
// made on that day after all cancellations and forfeits ... as well as an end
// of the week financial breakdown"). Same rules as the month-end invoice:
// trained, unmarked (counts as done), late cancellations, no-shows and
// in-time cancellations kept for a catch-up are paid; in-time cancellations,
// credited no-shows and the coach's own cancellations are not.

type EarningFields = Pick<LiveSession, "status" | "starts_at" | "minutes" | "charge" | "cancelled_by" | "fee"> & { due?: number | null };

/**
 * What a session brings in: its due amount after the joint-session rules
 * (0222: Dave training alone R750, Sharde who missed R250), or its fee.
 */
export function sessionAmount(s: { fee: number | null; due?: number | null }): number {
  return s.due != null ? Number(s.due) || 0 : Number(s.fee) || 0;
}

// For money, a session the coach cancelled but put on the catch-up list is
// charged like any other catch-up: the client keeps the session and the
// catch-up is free (GRIZZ 2026-11-22: "any client that goes to catch-up keeps
// the session so will never be charged for the catch-up. Only if I credit the
// slot ... Keep it standard across the board").
export function moneyKind(s: Pick<LiveSession, "status" | "starts_at" | "minutes" | "charge" | "cancelled_by">, now: Date = new Date()): SessionKind {
  const kind = sessionKind(s, now);
  return kind === "trainer" && s.charge === "makeup" ? "makeup" : kind;
}

const PAID: SessionKind[] = ["done", "unconfirmed", "late", "no_show", "makeup"];
const CREDITED: SessionKind[] = ["notice", "excused"];

export type Takings = {
  /** Money made: trained plus charged cancellations and no-shows. */
  made: number;
  /** Of that, from late cancellations and no-shows. */
  fromCancellations: number;
  /** Sessions that were not charged (in time, credited, coach cancelled). */
  credited: number;
  /** Sessions the coach cancelled or blocked out (0177): not charged. */
  byCoach: number;
  byCoachCount: number;
  /** Cancellations still waiting for "charge or credit?". */
  undecided: number;
  /** Booked and not happened yet. */
  toCome: number;
  trained: number;
  charged: number;
  creditedCount: number;
  undecidedCount: number;
  toComeCount: number;
};

const empty = (): Takings => ({
  made: 0,
  fromCancellations: 0,
  credited: 0,
  byCoach: 0,
  byCoachCount: 0,
  undecided: 0,
  toCome: 0,
  trained: 0,
  charged: 0,
  creditedCount: 0,
  undecidedCount: 0,
  toComeCount: 0,
});

export function takings(sessions: EarningFields[], now: Date = new Date()): Takings {
  const t = empty();
  for (const s of sessions) {
    const kind = moneyKind(s, now);
    const fee = Number(s.fee) || 0;
    const due = sessionAmount(s);
    if (PAID.includes(kind)) {
      t.made += due;
      if (kind === "done" || kind === "unconfirmed") t.trained += 1;
      else {
        t.fromCancellations += due;
        t.charged += 1;
      }
    } else if (CREDITED.includes(kind)) {
      // Missed while the partner trained alone: they still pay the balance.
      const paid = s.due != null ? Math.min(due, fee) : 0;
      t.made += paid;
      t.fromCancellations += paid;
      t.credited += fee - paid;
      t.creditedCount += 1;
    } else if (kind === "trainer") {
      t.byCoach += fee;
      t.byCoachCount += 1;
    } else if (kind === "decide") {
      t.undecided += fee;
      t.undecidedCount += 1;
    } else if (kind === "booked") {
      t.toCome += due;
      t.toComeCount += 1;
    }
  }
  return t;
}

/** Monday of the week the day is in, as a day key. */
export function weekStart(d: Date): string {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return dayKey(x);
}

/** The seven day keys of a week, Monday first. */
export function weekDays(monday: string): string[] {
  const [y, m, d] = monday.split("-").map(Number);
  return Array.from({ length: 7 }, (_, i) => dayKey(new Date(y, m - 1, d + i)));
}

export function shiftWeek(monday: string, by: number): string {
  const [y, m, d] = monday.split("-").map(Number);
  return dayKey(new Date(y, m - 1, d + 7 * by));
}

/** "Mon 2 Nov – Sun 8 Nov". */
export function weekLabel(monday: string): string {
  const days = weekDays(monday);
  const fmt = (k: string) => {
    const [y, m, d] = k.split("-").map(Number);
    const x = new Date(y, m - 1, d);
    return `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][x.getDay()]} ${d} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]}`;
  };
  return `${fmt(days[0])} – ${fmt(days[6])}`;
}

export type DayTakings = { day: string; takings: Takings; sessions: number };

/** Each day of the week with its takings, plus the week's total. */
export function weekTakings<T extends EarningFields>(
  sessions: T[],
  monday: string,
  now: Date = new Date()
): { days: DayTakings[]; total: Takings } {
  const days = weekDays(monday);
  const inWeek = sessions.filter((s) => s.status !== "removed" && days.includes(dayKey(s.starts_at)));
  return {
    days: days.map((day) => {
      const list = inWeek.filter((s) => dayKey(s.starts_at) === day);
      return { day, takings: takings(list, now), sessions: list.length };
    }),
    total: takings(inWeek, now),
  };
}

/** Takings per person for the week, biggest first. */
export function takingsByPerson<T extends EarningFields>(sessions: T[], who: (s: T) => string, now: Date = new Date()) {
  const groups = new Map<string, T[]>();
  for (const s of sessions) {
    if (s.status === "removed") continue;
    const name = who(s);
    groups.set(name, [...(groups.get(name) ?? []), s]);
  }
  return [...groups.entries()]
    .map(([name, list]) => ({ name, takings: takings(list, now) }))
    .sort((a, b) => b.takings.made - a.takings.made || a.name.localeCompare(b.name));
}

// Predicted income (GRIZZ, 2026-11-01: "as a motivation I would like a
// predicted weekly and monthly income. As well as predicted vs actual at the
// end of the week"). Predicted is everything that was on the calendar: each
// session's fee whatever happened to it, so cancellations and no-shows show
// as the gap between predicted and actual. Left out: catch-ups (they replace
// a session already counted) and sessions taken off the calendar before their
// time (moved or booked by mistake). One taken off after its time (a person
// not in the app who didn't come) still counts as predicted.
type PredictFields = EarningFields & Pick<LiveSession, "makeup_for" | "updated_at">;

export function predicted(sessions: PredictFields[]): number {
  let total = 0;
  for (const s of sessions) {
    if (s.makeup_for) continue;
    if (s.status === "removed" && new Date(s.updated_at).getTime() < new Date(s.starts_at).getTime()) continue;
    total += Number(s.fee) || 0;
  }
  return total;
}

export type Forecast = {
  predicted: number;
  made: number;
  toCome: number;
  /**
   * The countdown (GRIZZ: "drops as clients cancel or trainer cancels like a
   * countdown clock"): made + still to come + cancellations not decided yet.
   * Starts at predicted and only goes down.
   */
  heading: number;
  finished: boolean;
};

function forecast(sessions: PredictFields[], inRange: (day: string) => boolean, lastDay: string, now: Date): Forecast {
  const list = sessions.filter((s) => inRange(dayKey(s.starts_at)));
  const t = takings(list.filter((s) => s.status !== "removed"), now);
  return { predicted: predicted(list), made: t.made, toCome: t.toCome, heading: t.made + t.toCome + t.undecided, finished: dayKey(now) > lastDay };
}

/** The week from Monday: predicted, made so far, still to come. */
export function weekForecast(sessions: PredictFields[], monday: string, now: Date = new Date()): Forecast {
  const days = new Set(weekDays(monday));
  return forecast(sessions, (d) => days.has(d), weekDays(monday)[6], now);
}

/** The calendar month the day is in. */
export function monthForecast(sessions: PredictFields[], now: Date = new Date()): Forecast {
  const prefix = dayKey(now).slice(0, 8);
  const last = dayKey(new Date(now.getFullYear(), now.getMonth() + 1, 0));
  return forecast(sessions, (d) => d.startsWith(prefix), last, now);
}

/** "92%" of predicted made (0 when nothing was predicted). */
export function percentOf(made: number, predictedTotal: number): number {
  return predictedTotal > 0 ? Math.round((made / predictedTotal) * 100) : 0;
}

// Lost sessions and the income that can come back (GRIZZ, 2026-11-02: "every
// client that cancels and needs to be credited or caught up or if the trainer
// cancels those sessions must be added up in value and show the loss &
// possible income return if those sessions are caught up").
type LostFields = EarningFields & Pick<LiveSession, "client_id" | "makeup_session_id" | "invoice_id" | "credit_invoice_id">;

export type LostRow = { kind: "coach" | "credited" | "decide"; fee: number; back: "can" | "booked" | "no" };

export type Losses = {
  /** Sessions not paid for: your cancellations and in-time credits. */
  lost: number;
  lostCount: number;
  coach: number;
  coachCount: number;
  credited: number;
  creditedCount: number;
  /** Cancellations still to decide: not lost yet (charge or catch-up keeps them). */
  undecided: number;
  undecidedCount: number;
  /** What catch-ups (or charging) would still bring back. */
  canComeBack: number;
  canComeBackCount: number;
  /** Your cancellations whose catch-up is already booked. */
  bookedBack: number;
  bookedBackCount: number;
  /** Client in-time cancellations kept for a catch-up: already paid, time owed. */
  owedCount: number;
};

/** One session's part in the losses, or null when it isn't one. */
export function lostRow(s: LostFields, now: Date = new Date()): LostRow | null {
  const kind = moneyKind(s, now);
  const fee = Number(s.fee) || 0;
  // You cancelled and credited it. With a catch-up instead it's still charged,
  // so not lost (GRIZZ 2026-11-22).
  if (kind === "trainer") return { kind: "coach", fee, back: "no" };
  if (kind === "notice" || kind === "excused") {
    // Credited is the coach's decision (e.g. the client can't do catch-ups):
    // it isn't something to win back (GRIZZ, 2026-11-09).
    // Missed while the partner trained alone: only what's credited is lost.
    const paid = s.due != null ? Math.min(Number(s.due) || 0, fee) : 0;
    return { kind: "credited", fee: fee - paid, back: "no" };
  }
  if (kind === "decide") return { kind: "decide", fee, back: "can" };
  return null;
}

export function losses(sessions: LostFields[], now: Date = new Date()): Losses {
  const t: Losses = {
    lost: 0,
    lostCount: 0,
    coach: 0,
    coachCount: 0,
    credited: 0,
    creditedCount: 0,
    undecided: 0,
    undecidedCount: 0,
    canComeBack: 0,
    canComeBackCount: 0,
    bookedBack: 0,
    bookedBackCount: 0,
    owedCount: 0,
  };
  for (const s of sessions) {
    if (moneyKind(s, now) === "makeup" && s.client_id && !s.makeup_session_id) t.owedCount += 1;
    const r = lostRow(s, now);
    if (!r) continue;
    if (r.back === "booked") {
      t.bookedBack += r.fee;
      t.bookedBackCount += 1;
      continue;
    }
    if (r.kind === "decide") {
      t.undecided += r.fee;
      t.undecidedCount += 1;
      continue;
    }
    t.lost += r.fee;
    t.lostCount += 1;
    if (r.kind === "coach") {
      t.coach += r.fee;
      t.coachCount += 1;
    } else {
      t.credited += r.fee;
      t.creditedCount += 1;
    }
    if (r.back === "can") {
      t.canComeBack += r.fee;
      t.canComeBackCount += 1;
    }
  }
  return t;
}

/** The coach cancelled it (one session, blocked-out time or a holiday), whatever was chosen for it after. */
export function coachCancelled(s: Pick<LiveSession, "status" | "cancelled_by">): boolean {
  return s.status === "cancelled" && s.cancelled_by === "trainer";
}

export type DayLost = {
  /** Sessions cancelled; a joint one counts once. */
  count: number;
  /** What the cancelled sessions were worth, all together. */
  total: number;
  /** Of that, on the catch-up list: still charged, so kept if the catch-up is done. */
  catchUp: number;
};

/**
 * What a day's cancelling costs the coach (GRIZZ, 2026-12-22: "all the
 * sessions he cancelled, and then total money lost for that day ... as a lump
 * sum"). Every session counts at its full fee, catch-ups too, because that
 * day's time earned nothing; the losses card on Today counts only what isn't
 * charged in the end. Someone booked again at the same time isn't lost.
 */
export function dayLost(sessions: (EarningFields & Pick<LiveSession, "client_id" | "guest_name">)[]): DayLost {
  const t: DayLost = { count: 0, total: 0, catchUp: 0 };
  const slots = new Set<string>();
  for (const s of withoutReplaced(sessions)) {
    if (!coachCancelled(s)) continue;
    const fee = Number(s.fee) || 0;
    slots.add(s.starts_at);
    t.total += fee;
    if (s.charge === "makeup") t.catchUp += fee;
  }
  t.count = slots.size;
  return t;
}

/** Days with sessions where the coach cancelled every one of them. */
export function daysCancelled(sessions: Pick<LiveSession, "status" | "cancelled_by" | "starts_at" | "client_id" | "guest_name">[]): Set<string> {
  const off = new Map<string, boolean>();
  for (const s of withoutReplaced(sessions)) {
    if (s.status === "removed") continue;
    const day = dayKey(s.starts_at);
    off.set(day, (off.get(day) ?? true) && coachCancelled(s));
  }
  return new Set([...off].filter(([, all]) => all).map(([day]) => day));
}
