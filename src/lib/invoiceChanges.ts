import type { InvoiceLine, LiveSession, SessionInvoice } from "@/types/database";

export type TakenOff = { id: string; at: string; who: string | null };

/**
 * What the trainer can change on one invoice (0256): credits the client may
 * have deducted already (only while the invoice isn't sent: a sent one has
 * given the credit), sessions taken off that can be put back, and sessions
 * charged on it.
 */
export function invoiceChanges(
  inv: Pick<SessionInvoice, "lines" | "sent_at">,
  lastMonth: Pick<LiveSession, "id" | "starts_at" | "guest_name" | "client_id" | "off_to">[]
): { credits: InvoiceLine[]; takenOff: TakenOff[]; charged: InvoiceLine[] } {
  const byDate = (a: { at: string }, b: { at: string }) => a.at.localeCompare(b.at);
  const lines = [...inv.lines].sort(byDate);
  const names = new Map(lines.map((l) => [l.client_id ?? "", l.who ?? null]));
  const off = new Map<string, TakenOff>();
  for (const l of lines) if (l.off) off.set(l.id, { id: l.id, at: l.at, who: l.who ?? null });
  // Taken off last month's invoice from here. After sending, putting one back
  // would only reach the month after, so it's done on that month's invoice.
  if (!inv.sent_at)
    for (const s of lastMonth)
      if (s.off_to != null && !off.has(s.id)) off.set(s.id, { id: s.id, at: s.starts_at, who: s.client_id ? (names.get(s.client_id) ?? null) : (s.guest_name ?? null) });
  return {
    credits: inv.sent_at ? [] : lines.filter((l) => l.role === "credit" && l.billed != null),
    takenOff: [...off.values()].sort(byDate),
    charged: lines.filter((l) => l.role === "charge" && !l.off && Number(l.amount) > 0),
  };
}
