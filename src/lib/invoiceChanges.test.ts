import { describe, expect, it } from "vitest";
import { invoiceChanges } from "@/lib/invoiceChanges";
import { invoiceSum, rundownRows, sumRows } from "@/lib/invoiceRundown";
import type { InvoiceLine, LiveSession, SessionInvoice } from "@/types/database";

const line = (id: string, at: string, role: InvoiceLine["role"], amount: number, more: Partial<InvoiceLine> = {}) =>
  ({ id, client_id: "c", who: "Steve", at: `${at}T06:00:00+02:00`, kind: "booked", role, amount, fee: 600, ...more }) as InvoiceLine;
const dec15 = {
  id: "d15", client_id: "c", guest_name: null, starts_at: "2026-12-15T06:00:00+02:00", minutes: 40, status: "cancelled",
  cancelled_by: "client", charge: "credit", makeup_for: null, makeup_session_id: null, away_id: "a", note: null, off_to: 0,
} as unknown as LiveSession;
const inv = {
  month: "2027-01-01",
  total: 1100,
  sent_at: null,
  lines: [line("d22", "2026-12-22", "credit", -600, { billed: 600 }), line("j5", "2027-01-05", "charge", 600), line("j12", "2027-01-12", "charge", 600), line("j19", "2027-01-19", "charge", 600), line("j26", "2027-01-26", "diary", 0, { off: true, was: 600 })],
  extras: [{ id: "x", label: "Discount", amount: -100 }],
} as unknown as SessionInvoice;

describe("changing one invoice", () => {
  it("lists credits to take off, what's taken off, and sessions charged", () => {
    const c = invoiceChanges(inv, [dec15]);
    expect(c.credits.map((l) => l.id)).toEqual(["d22"]);
    expect(c.takenOff.map((l) => [l.id, l.who])).toEqual([["d15", "Steve"], ["j26", "Steve"]]);
    expect(c.charged.map((l) => l.id)).toEqual(["j5", "j12", "j19"]);
  });
  it("a sent invoice keeps its credits, and only its own sessions go back", () => {
    const c = invoiceChanges({ ...inv, sent_at: "2026-12-28" }, [dec15]);
    expect(c.credits).toEqual([]);
    expect(c.takenOff.map((l) => l.id)).toEqual(["j26"]);
  });
  it("the sum shows the trainer's own amounts and adds up", () => {
    const sum = invoiceSum(inv, 0);
    expect(sumRows(sum, inv.month, "ZAR").map((r) => `${r.label} = ${r.value}`.replace(/\s/g, " "))).toEqual([
      "3 January sessions × R600 = R1 800",
      "− 1 credit from December = − R600",
      "− Discount = − R100",
    ]);
    expect(sum.booked.amount - sum.credits.amount - 100).toBe(inv.total);
  });
  it("the rundown says a day was already taken off, with no amount", () => {
    const [r] = rundownRows([dec15], [], inv, { who: "client" });
    expect([r.text, r.after, r.amount]).toEqual(["✈️ You were away", "already taken off", null]);
  });
});
