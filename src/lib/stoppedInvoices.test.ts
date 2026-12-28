import { describe, expect, it } from "vitest";
import { isStoppedDraft } from "@/lib/stoppedInvoices";
import type { ClientStop, InvoiceLine, LiveSession, SessionInvoice } from "@/types/database";

const stop = (o: Partial<ClientStop>) => ({ client_id: null, guest_key: null, from_at: "2026-12-21T22:00:00+00:00", undone_at: null, ...o }) as ClientStop;
const camilla = stop({ client_id: "cam" });
const jade = stop({ guest_key: "jade" });
const line = (client_id: string | null, who: string, role: InvoiceLine["role"], amount: number) => ({ client_id, who, role, amount }) as InvoiceLine;
const inv = {
  client_id: "cam", guest_key: null, guest_name: null, status: "draft", total: -900,
  lines: [line("cam", "Camilla", "credit", -450), line(null, "Jade", "credit", -450)],
} as unknown as SessionInvoice;
const session = (o: Partial<LiveSession>) => ({ client_id: "cam", guest_name: null, status: "booked", starts_at: "2027-01-05T04:00:00Z", ...o }) as LiveSession;

describe("drafts for people who stopped training", () => {
  it("off the list when everyone on it stopped and nothing is charged", () => {
    expect(isStoppedDraft(inv, [camilla, jade], [session({ status: "removed" }), session({ status: "done", starts_at: "2026-12-10T04:00:00Z" })])).toBe(true);
  });
  it("stays when the partner still trains, or the stop was undone", () => {
    expect(isStoppedDraft(inv, [camilla], [])).toBe(false);
    expect(isStoppedDraft(inv, [camilla, { ...jade, undone_at: "2026-12-23" }], [])).toBe(false);
  });
  it("stays when they came back", () => {
    expect(isStoppedDraft(inv, [camilla, jade], [session({ client_id: null, guest_name: "Jade" })])).toBe(false);
  });
  it("stays when there's still something to pay, or it was sent", () => {
    expect(isStoppedDraft({ ...inv, lines: [...inv.lines, line("cam", "Camilla", "charge", 450)] }, [camilla, jade], [])).toBe(false);
    expect(isStoppedDraft({ ...inv, total: 100 }, [camilla, jade], [])).toBe(false);
    expect(isStoppedDraft({ ...inv, status: "sent" }, [camilla, jade], [])).toBe(false);
  });
});
