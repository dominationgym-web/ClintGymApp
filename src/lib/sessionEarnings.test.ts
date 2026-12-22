import type { LiveSession } from "@/types/database";
import { describe, expect, it } from "vitest";
import { losses, monthForecast, percentOf, predicted, shiftWeek, takings, takingsByPerson, weekDays, weekForecast, weekLabel, weekStart, weekTakings, dayLost, daysCancelled } from "./sessionEarnings";

const now = new Date(2026, 10, 4, 12, 0); // Wed 4 Nov 2026, 12:00
const at = (d: number, h: number) => new Date(2026, 10, d, h, 0).toISOString();
const s = (o: Partial<Parameters<typeof takings>[0][number]> & { who?: string }) => ({
  status: "booked" as const,
  starts_at: at(4, 6),
  minutes: 40,
  charge: null,
  cancelled_by: null,
  fee: 350,
  who: "A",
  ...o,
});

describe("takings", () => {
  it("uses the joint-session amounts: Dave alone R750, Sharde who missed R250 (0222)", () => {
    const t = takings(
      [
        s({ status: "done", fee: 500, due: 750 }),
        s({ status: "cancelled", charge: "credit", cancelled_by: "client", fee: 500, due: 250 }),
        s({ status: "cancelled", charge: "charge", cancelled_by: "client", fee: 500, due: 250 }),
      ],
      now
    );
    expect(t.made).toBe(1250);
    expect(t.fromCancellations).toBe(500);
    expect(t.credited).toBe(250);
  });
  it("counts trained, charged cancellations and no-shows, and leaves out credits", () => {
    const t = takings(
      [
        s({ status: "done" }),
        s({ status: "booked", starts_at: at(4, 5) }), // over, not marked: counts as done
        s({ status: "cancelled", charge: "charge", cancelled_by: "client" }), // late
        s({ status: "no_show", charge: "charge" }),
        s({ status: "cancelled", charge: "credit", cancelled_by: "client" }), // in time
        s({ status: "cancelled", cancelled_by: "trainer", charge: "credit" }),
        s({ status: "cancelled", cancelled_by: "trainer", charge: "makeup" }), // you cancelled, catch-up: still charged
        s({ status: "cancelled", charge: null, cancelled_by: "client" }), // decide
        s({ status: "booked", starts_at: at(4, 17) }), // still to come
        s({ status: "removed" }),
      ],
      now
    );
    expect(t.made).toBe(1750);
    expect(t.trained).toBe(2);
    expect(t.charged).toBe(3);
    expect(t.fromCancellations).toBe(1050);
    expect(t.credited).toBe(350);
    expect(t.creditedCount).toBe(1);
    expect(t.byCoach).toBe(350);
    expect(t.byCoachCount).toBe(1);
    expect(t.undecided).toBe(350);
    expect(t.toCome).toBe(350);
  });
  it("uses each session's own fee", () => {
    expect(takings([s({ status: "done", fee: 250 }), s({ status: "done", fee: 500 })], now).made).toBe(750);
  });
});

describe("weeks", () => {
  it("starts on Monday", () => {
    expect(weekStart(now)).toBe("2026-11-02");
    expect(weekStart(new Date(2026, 10, 8))).toBe("2026-11-02");
    expect(weekStart(new Date(2026, 10, 9))).toBe("2026-11-09");
    expect(weekDays("2026-11-02")).toHaveLength(7);
    expect(weekDays("2026-10-26")[6]).toBe("2026-11-01");
    expect(shiftWeek("2026-11-02", -1)).toBe("2026-10-26");
    expect(weekLabel("2026-11-02")).toBe("Mon 2 Nov – Sun 8 Nov");
  });
  it("adds up each day and the week", () => {
    const list = [s({ status: "done", starts_at: at(2, 6) }), s({ status: "done", starts_at: at(3, 6), who: "B" }), s({ status: "done", starts_at: at(9, 6) })];
    const w = weekTakings(list, "2026-11-02", now);
    expect(w.total.made).toBe(700);
    expect(w.days[0].takings.made).toBe(350);
    expect(w.days[2].sessions).toBe(0);
    expect(takingsByPerson(list.slice(0, 2), (x) => x.who, now).map((p) => p.name)).toEqual(["A", "B"]);
  });
});

describe("predicted income", () => {
  const p = (o: Partial<Parameters<typeof predicted>[0][number]>) => ({ ...s({}), makeup_for: null, updated_at: at(1, 9), ...o });
  const list = [
    p({ status: "done", starts_at: at(2, 6) }), // Mon, trained
    p({ status: "cancelled", charge: "credit", cancelled_by: "client", starts_at: at(3, 6) }), // in time: predicted, not made
    p({ status: "booked", starts_at: at(6, 6) }), // Fri, to come
    p({ status: "booked", starts_at: at(5, 6), makeup_for: "x", fee: 0 }), // catch-up: not predicted again
    p({ status: "removed", starts_at: at(4, 6), updated_at: at(3, 9) }), // moved before: left out
    p({ status: "removed", starts_at: at(3, 17), updated_at: at(3, 19) }), // didn't come: predicted
    p({ status: "booked", starts_at: at(10, 6) }), // next week
    p({ status: "done", starts_at: new Date(2026, 9, 30, 6).toISOString() }), // October
  ];
  it("counts what was on the calendar, whatever happened", () => {
    expect(predicted(list)).toBe(350 * 6);
  });
  it("gives the week and the month, predicted against made", () => {
    const w = weekForecast(list, "2026-11-02", now);
    expect(w).toEqual({ predicted: 1400, made: 350, toCome: 350, heading: 700, finished: false });
    expect(weekForecast(list, "2026-11-02", new Date(2026, 10, 9, 8)).finished).toBe(true);
    const m = monthForecast(list, now);
    expect(m.predicted).toBe(1750);
    expect(m.made).toBe(350);
    expect(percentOf(350, 1400)).toBe(25);
    expect(percentOf(0, 0)).toBe(0);
  });
});

describe("losses", () => {
  const l = (o: Partial<Parameters<typeof losses>[0][number]>) => ({ ...s({}), client_id: "c1", makeup_session_id: null, invoice_id: null, credit_invoice_id: null, ...o });
  it("adds up lost sessions and what catch-ups bring back", () => {
    const t = losses(
      [
        l({ status: "cancelled", cancelled_by: "trainer", charge: "makeup" }), // you cancelled, catch-up owed: still charged, time owed
        l({ status: "cancelled", cancelled_by: "trainer", charge: "makeup", makeup_session_id: "m1" }), // catch-up booked: not lost
        l({ status: "cancelled", cancelled_by: "trainer", charge: "credit", client_id: null }), // name only: lost
        l({ status: "cancelled", cancelled_by: "client", charge: "credit" }), // credited: decided, not won back
        l({ status: "cancelled", cancelled_by: "client", charge: "credit", credit_invoice_id: "i1" }), // credited on an invoice: lost
        l({ status: "cancelled", cancelled_by: "client", charge: null }), // decide
        l({ status: "cancelled", cancelled_by: "client", charge: "makeup" }), // already paid, time owed
        l({ status: "done" }),
      ],
      now
    );
    expect(t.lost).toBe(350 * 3);
    expect(t.coach).toBe(350);
    expect(t.credited).toBe(700);
    expect(t.undecided).toBe(350);
    expect(t.canComeBack).toBe(0);
    expect(t.bookedBack).toBe(0);
    expect(t.owedCount).toBe(2);
  });
});

describe("a day the coach cancelled", () => {
  const l = (o: Partial<LiveSession>) => ({ ...s({}), client_id: null as string | null, guest_name: null as string | null, ...o });
  const off = { status: "cancelled", cancelled_by: "trainer" } as const;
  const day = (d: number, h: number) => new Date(2026, 10, d, h).toISOString();
  it("adds up every session he cancelled, catch-ups too, and nobody else's", () => {
    const t = dayLost([
      l({ ...off, client_id: "a", charge: "makeup", fee: 400, starts_at: day(4, 6) }),
      l({ ...off, client_id: "b", charge: "credit", fee: 600, starts_at: day(4, 7) }),
      // a joint session: both fees, one session
      l({ ...off, guest_name: "Zoe", charge: "makeup", fee: 190, starts_at: day(4, 8) }),
      l({ ...off, guest_name: "Mia", charge: "makeup", fee: 190, starts_at: day(4, 8) }),
      l({ status: "cancelled", cancelled_by: "client", client_id: "c", charge: "credit", fee: 500, starts_at: day(4, 9) }),
      l({ status: "done", client_id: "d", fee: 500, starts_at: day(4, 10) }),
      // cancelled, then booked again at the same time: not lost
      l({ ...off, client_id: "e", charge: "makeup", fee: 500, starts_at: day(4, 11) }),
      l({ status: "booked", client_id: "e", fee: 500, starts_at: day(4, 11) }),
    ]);
    expect(t).toEqual({ count: 3, total: 1380, catchUp: 780 });
  });
  it("marks a day only when all of it was cancelled by the coach", () => {
    const days = daysCancelled([
      l({ ...off, client_id: "a", starts_at: day(4, 6) }),
      l({ status: "removed", client_id: "b", starts_at: day(4, 7) }),
      l({ ...off, client_id: "a", starts_at: day(5, 6) }),
      l({ status: "done", client_id: "b", starts_at: day(5, 7) }),
      l({ status: "removed", client_id: "b", starts_at: day(6, 7) }),
    ]);
    expect([...days]).toEqual(["2026-11-04"]);
  });
});
