import { describe, expect, it } from "vitest";
import { invoiceSum, rundownCounts, rundownMonth, rundownRows, sumRows } from "@/lib/invoiceRundown";
import { invoiceText } from "@/lib/liveSessions";
import type { InvoiceLine, LiveSession, SessionInvoice } from "@/types/database";

// GRIZZ's example (2026-12-05): Sarah, Tue & Thu 06:30 at R350, January invoice made on 28 Dec.
const at = (d: string) => `2026-${d}T06:30:00+02:00`;
let n = 0;
const ses = (d: string, extra: Partial<LiveSession> = {}): LiveSession =>
  ({
    id: extra.id ?? `s${++n}`,
    trainer_id: "t",
    client_id: "sarah",
    guest_name: null,
    starts_at: at(d),
    minutes: 40,
    fee: 350,
    status: "done",
    cancelled_by: null,
    charge: null,
    makeup_for: null,
    makeup_session_id: null,
    away_id: null,
    note: null,
    ...extra,
  }) as LiveSession;

const dec = [
  ses("12-01"),
  ses("12-03"),
  ses("12-08", { id: "tue8", status: "cancelled", cancelled_by: "client", charge: "makeup", makeup_session_id: "cu12" }),
  ses("12-10", { status: "cancelled", cancelled_by: "client", charge: "charge" }),
  ses("12-15"),
  ses("12-17", { id: "thu17", status: "cancelled", cancelled_by: "trainer", charge: "credit" }),
  ses("12-22", { id: "tue22", status: "cancelled", away_id: "a1", charge: "makeup", makeup_session_id: "cu28" }),
  ses("12-24", { status: "cancelled", away_id: "a1", charge: "makeup" }),
  ses("12-29", { status: "booked" }),
  ses("12-31", { id: "thu31", status: "cancelled", cancelled_by: "trainer", charge: "credit" }),
  ses("12-12", { id: "cu12", makeup_for: "tue8", fee: 0 }),
  ses("12-28", { id: "cu28", makeup_for: "tue22", fee: 0 }),
];

const line = (id: string, d: string, role: InvoiceLine["role"], amount: number): InvoiceLine =>
  ({ id, client_id: "sarah", who: "Sarah Jacobs", at: at(d), kind: role === "credit" ? "trainer" : "booked", role, amount, fee: 350 }) as InvoiceLine;

const jan = ["01-05", "01-07", "01-12", "01-14", "01-19", "01-21", "01-26", "01-28"].map((d, i) => ({ ...line(`j${i}`, d, "charge", 350), at: `2027-${d}T06:30:00+02:00` }));
const inv = {
  id: "inv",
  trainer_id: "t",
  client_id: "sarah",
  month: "2027-01-01",
  billing: "advance",
  currency: "ZAR",
  lines: [...jan, line("thu17", "12-17", "credit", -350), line("thu31", "12-31", "credit", -350)],
  charged: 2800,
  credited: 700,
  total: 2100,
  undecided: 0,
  unconfirmed: 0,
  status: "draft",
  away: [{ who: "coach", name: "Old Year's Day", from: "2026-12-31", until: "2026-12-31" }],
} as unknown as SessionInvoice;

const now = new Date("2026-12-31T20:00:00+02:00");

describe("invoice rundown (layout 3)", () => {
  it("covers last month for advance invoices", () => {
    expect(rundownMonth(inv)).toBe("2026-12-01");
    expect(rundownMonth({ ...inv, billing: "arrears" })).toBe("2027-01-01");
  });

  it("lists every December session, catch-ups on the session they make up for", () => {
    const rows = rundownRows(dec, dec.filter((s) => s.makeup_for), inv, { who: "client", now });
    expect(rows.map((r) => [r.days, r.text, r.after, r.amount])).toEqual([
      ["Tue 1, Thu 3", "✅ Trained", null, null],
      ["Tue 8", "🟢 Cancelled in time", "🔁 caught up Sat 12 Dec", null],
      ["Thu 10", "🔴 Late cancellation", "charged", null],
      ["Tue 15", "✅ Trained", null, null],
      ["Thu 17", "🔵 Coach cancelled", null, -350],
      ["Tue 22", "✈️ You were away", "🔁 caught up Mon 28 Dec", null],
      ["Thu 24", "✈️ You were away", "🔁 catch-up still to do", null],
      ["Tue 29", "✅ Trained", null, null],
      ["Thu 31", "🌴 Old Year's Day, coach off", null, -350],
    ]);
    expect(rundownCounts(dec)).toEqual({ booked: 10, changes: 6 });
  });

  it("adds up: sessions booked, less credits, catch-ups free", () => {
    const sum = invoiceSum(inv, 1);
    expect(sumRows(sum, inv.month, "ZAR").map((r) => `${r.label} = ${r.value}`.replace(/\s/g, " "))).toEqual([
      "8 January sessions × R350 = R2 800",
      "− 2 credits from December = − R700",
      "+ 1 catch-up to do (free) = R0",
    ]);
    expect(sum.booked.amount - sum.credits.amount + sum.added.amount).toBe(inv.total);
  });

  it("WhatsApp copy: sum first, then the rundown, then January", () => {
    const rows = rundownRows(dec, dec.filter((s) => s.makeup_for), inv, { who: "client", now });
    const text = invoiceText(inv, "Sarah Jacobs", "GRIZZ", {
      style: "whatsapp",
      catchUpsOwed: 1,
      sum: sumRows(invoiceSum(inv, 1), inv.month, "ZAR"),
      rundown: { month: "2026-12-01", rows },
    }).replace(/[\u00a0\u202f]/g, " ");
    const total = text.indexOf("*Total due: R2 100*");
    const rundown = text.indexOf("*December rundown*");
    const january = text.indexOf("*January sessions*");
    expect(total).toBeGreaterThan(0);
    expect(rundown).toBeGreaterThan(total);
    expect(january).toBeGreaterThan(rundown);
    expect(text).toContain("Thu 17 · 🔵 Coach cancelled · − R350");
    // December credits sit in the rundown, not again under January.
    expect(text.slice(january, text.indexOf("*Away*"))).not.toContain("Dec");
  });
});
