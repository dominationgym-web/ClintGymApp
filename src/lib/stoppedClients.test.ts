import { describe, expect, it } from "vitest";
import { firstChoice, maybeStopped, sendChoice, stopInvoices } from "@/lib/stoppedClients";
import type { ClientStop, InvoiceLine, LiveRepeat, LiveSession, SessionInvoice } from "@/types/database";

const now = new Date("2026-12-29T05:30:00Z");
// Bianca as it really was: away until 4 January, weekly times taken off from 5 January.
const rep = (o: Partial<LiveRepeat> = {}) => ({ id: "r", client_id: null, guest_name: "Bianca", ended_at: "2027-01-05T08:00:00Z", updated_at: "2026-12-28T11:06:10Z", ...o }) as LiveRepeat;
const ses = (o: Partial<LiveSession> = {}) =>
  ({ id: "a", client_id: null, guest_name: "Bianca", status: "cancelled", charge: "credit", away_id: "w", starts_at: "2026-12-31T08:00:00Z", created_at: "2026-11-12T09:32:00Z", ...o }) as LiveSession;
const line = (id: string, at: string, o: Partial<InvoiceLine> = {}) => ({ id, at, who: "Bianca", client_id: null, kind: "booked", role: "charge", amount: 700, ...o }) as unknown as InvoiceLine;
const inv = (o: Partial<SessionInvoice> = {}) =>
  ({ id: "jan", client_id: null, guest_key: "bianca", guest_name: "Bianca", month: "2027-01-01", status: "draft", total: 1400, lines: [line("j1", "2027-01-05T08:00:00Z"), line("j2", "2027-01-07T08:00:00Z")], ...o }) as SessionInvoice;
const bianca = { clientId: null, name: "Bianca" };

describe("asking if a client stopped", () => {
  it("asks when the weekly times are off but the name and invoice are still there", () => {
    const [p] = maybeStopped([rep()], [ses()], [], [inv()], now);
    expect(p).toMatchObject({ who: bianca, slots: 1, invoices: 1 });
  });
  it("doesn't ask while a weekly time runs, something is booked later, or they were booked again", () => {
    expect(maybeStopped([rep(), rep({ id: "r2", ended_at: null })], [ses()], [], [inv()], now)).toEqual([]);
    expect(maybeStopped([rep()], [ses(), ses({ status: "booked", starts_at: "2027-01-12T08:00:00Z" })], [], [inv()], now)).toEqual([]);
    expect(maybeStopped([rep()], [ses({ created_at: "2026-12-28T12:00:00Z" })], [], [inv()], now)).toEqual([]);
  });
  it("doesn't ask when already stopped, nothing is left, or it was long ago", () => {
    const stop = { client_id: null, guest_key: "bianca", undone_at: null } as ClientStop;
    expect(maybeStopped([rep()], [ses()], [stop], [inv()], now)).toEqual([]);
    expect(maybeStopped([rep()], [], [], [], now)).toEqual([]);
    expect(maybeStopped([rep({ updated_at: "2026-10-01T00:00:00Z" })], [ses()], [], [inv()], now)).toEqual([]);
  });
});

describe("their invoices when they stop", () => {
  const off = [ses({ id: "j1", status: "removed" }), ses({ id: "j2", status: "removed" })];
  it("takes off sessions already gone from the calendar", () => {
    const [x] = stopInvoices([inv()], bianca, off, now.getTime());
    expect(x).toMatchObject({ now: 1400, trained: 0, shared: false, options: ["trained", "keep"] });
    expect(firstChoice(x)).toBe("trained");
    expect(sendChoice(x, "keep")).toBe("keep");
  });
  it("only what comes off from the day picked", () => {
    const booked = [ses({ id: "j1", status: "booked" }), ses({ id: "j2", status: "booked" })];
    const [x] = stopInvoices([inv()], bianca, booked, new Date("2027-01-06T00:00:00Z").getTime());
    expect(x).toMatchObject({ trained: 700, options: ["trained", "clear", "keep"] });
  });
  it("always asks about money owed back", () => {
    const [x] = stopInvoices([inv({ total: -4900, lines: [line("n", "2026-11-05T08:00:00Z", { role: "credit", amount: -4900 })] })], bianca, [], now.getTime());
    expect(x.options).toEqual(["keep", "clear"]);
    expect(firstChoice(x)).toBeNull();
    expect(sendChoice(x, "keep")).toBe("trained");
  });
  it("a shared invoice only loses their own sessions; other people's and paid ones aren't touched", () => {
    const joint = inv({ total: 1400, lines: [line("j1", "2027-01-05T08:00:00Z"), line("s1", "2027-01-05T08:00:00Z", { who: "Sharde" })] });
    expect(stopInvoices([joint], bianca, off, now.getTime())[0]).toMatchObject({ shared: true, trained: 700, options: [] });
    expect(stopInvoices([inv({ status: "paid" }), inv({ guest_key: "russel", guest_name: "Russel", lines: [] })], bianca, off, now.getTime())).toEqual([]);
  });
});
