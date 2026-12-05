import React, { useState } from "react";
import { Text, View } from "react-native";
import Pressable from "@/components/Pressable";
import { BRAND_GOLD } from "@/lib/brand";
import { KIND_STYLE, awayLines, billingLabel, clockLabel, dayLabel, invoicePeople, jointNote, kindDetail, monthLabel, sessionMoney } from "@/lib/liveSessions";
import type { InvoiceLine, SessionInvoice } from "@/types/database";
import SessionProofModal from "@/components/sessions/SessionProofModal";
import { themeBg, themeText, themedStyles } from "@/lib/theme";
import { useCatchUpsOwed } from "@/lib/catchUpsOwedQuery";
import { inInvoiceMonth, invoiceSum, rundownCounts, rundownRows, sumRows, type RundownRow } from "@/lib/invoiceRundown";
import { useInvoiceRundown } from "@/lib/invoiceRundownQuery";

// One month's invoice, sum first (GRIZZ 2026-12-05, layout 3): the total and
// a simple sum at the top (sessions booked, less credits, catch-ups to do),
// then last month's full rundown and this month's sessions as headings that
// open when tapped. The session list is still the diary GRIZZ asked for on
// 2026-10-31: late cancellations in red, in-time ones in green, 📸 proof.
export default function SessionInvoiceView({ invoice, who }: { invoice: SessionInvoice; who: "trainer" | "client" }) {
  const [proof, setProof] = useState<InvoiceLine | null>(null);
  const [open, setOpen] = useState<"rundown" | "sessions" | null>(null);
  // Catch-ups still owed right now, so the client sees their coach knows
  // about them (GRIZZ 2026-11-30). Live, so it shows on sent invoices too.
  const owed = useCatchUpsOwed(invoice.trainer_id, invoice.client_id, invoice.client_id ? null : invoice.guest_name);
  const rundown = useInvoiceRundown(invoice);
  const status =
    invoice.status === "paid" ? "✅ Paid" : invoice.status === "sent" ? (who === "client" ? "Not paid yet" : "Sent · not paid yet") : "Draft · not sent yet";
  const sum = invoiceSum(invoice, owed?.length ?? 0);
  // Worded the way the client gets it, on the trainer's side too (GRIZZ 2026-12-05:
  // "displayed as it will be sent"). The trainer's to-dos stay in the box above.
  const rows = rundown ? rundownRows(rundown.sessions, rundown.catchUps, invoice, { names: rundown.names, who: "client" }) : [];
  const counts = rundown ? rundownCounts(rundown.sessions) : null;
  // With last month's rundown showing, its credits sit there; this month's list is this month only.
  const sessionLines = rows.length ? invoice.lines.filter((l) => inInvoiceMonth(l, invoice.month)) : invoice.lines;
  const people = invoicePeople(sessionLines);
  const booked = sessionLines.filter((l) => l.role !== "credit" && l.role !== "extra" && l.kind !== "removed").length;
  const month = monthLabel(invoice.month).split(" ")[0];
  const toggle = (k: "rundown" | "sessions") => setOpen(open === k ? null : k);

  return (
    <View>
      <Text style={styles.title}>Invoice · {monthLabel(invoice.month)}</Text>
      <Text style={styles.meta}>
        {billingLabel(invoice.billing)} · {status}
      </Text>
      {who === "trainer" && invoice.status === "draft" && (invoice.unconfirmed > 0 || invoice.undecided > 0) ? (
        <View style={styles.warn}>
          {invoice.unconfirmed > 0 ? (
            <Text style={styles.warnText}>
              {invoice.unconfirmed} past session{invoice.unconfirmed === 1 ? " isn't" : "s aren't"} marked yet, so {invoice.unconfirmed === 1 ? "it's" : "they're"} charged as done.
            </Text>
          ) : null}
          {invoice.undecided > 0 ? (
            <Text style={styles.warnText}>
              {invoice.undecided} cancellation{invoice.undecided === 1 ? " needs" : "s need"} charge or credit, so {invoice.undecided === 1 ? "it isn't" : "they aren't"} on yet.
            </Text>
          ) : null}
        </View>
      ) : null}

      <Text style={styles.big}>{sessionMoney(Math.abs(sum.total), invoice.currency)}</Text>
      <Text style={styles.bigLabel}>{sum.total < 0 ? "In credit" : invoice.status === "paid" ? "Paid" : "Total due"}</Text>

      <View style={styles.sum}>
        {sumRows(sum, invoice.month, invoice.currency).map((r) => (
          <Row key={r.label} label={r.label} value={r.value} credit={r.credit} />
        ))}
        <View style={styles.sumLine} />
        <Row label={sum.total < 0 ? "In credit" : "Total"} value={sessionMoney(Math.abs(sum.total), invoice.currency)} strong />
      </View>

      {rows.length && rundown ? (
        <>
          <Pressable style={[styles.head, open === "rundown" && styles.headOpen]} onPress={() => toggle("rundown")}>
            <Text style={styles.headText} numberOfLines={1}>
              📅 {monthLabel(rundown.month).split(" ")[0]} rundown {open === "rundown" ? "⌄" : "›"}
            </Text>
            <Text style={styles.headCount}>
              {counts!.booked} booked · {counts!.changes} change{counts!.changes === 1 ? "" : "s"}
            </Text>
          </Pressable>
          {open === "rundown" ? (
            <View style={styles.openBox}>
              {rows.map((r) => (
                <View key={r.key} style={[styles.rLine, { borderLeftColor: themeBg(TONE[r.tone]) }]}>
                  <Text style={styles.rDays}>{r.days}</Text>
                  <View style={{ flex: 1 }}>
                    {r.who ? <Text style={styles.rWho}>{r.who}</Text> : null}
                    <Text style={styles.rText}>
                      {r.text}
                      {r.after ? <Text style={styles.rAfter}> · {r.after}</Text> : null}
                    </Text>
                  </View>
                  {r.amount !== null ? (
                    <Text style={[styles.rAmount, r.amount < 0 && styles.creditText]}>
                      {r.amount < 0 ? `− ${sessionMoney(-r.amount, invoice.currency)}` : `+ ${sessionMoney(r.amount, invoice.currency)}`}
                    </Text>
                  ) : null}
                </View>
              ))}
              <AwayBox invoice={invoice} />
            </View>
          ) : null}
        </>
      ) : null}

      {/* With last month's rundown, the sum already counts this month's sessions:
          no list of dates (GRIZZ 2026-12-05: "we don't need ... Jan sessions"). */}
      {rows.length ? null : (
        <Pressable style={[styles.head, open === "sessions" && styles.headOpen]} onPress={() => toggle("sessions")}>
          <Text style={styles.headText} numberOfLines={1}>
            🗓️ {month} sessions {open === "sessions" ? "⌄" : "›"}
          </Text>
          <Text style={styles.headCount}>
            {booked} booked{owed?.length ? ` + ${owed.length} catch-up${owed.length === 1 ? "" : "s"}` : ""}
          </Text>
        </Pressable>
      )}
      {open === "sessions" && !rows.length ? (
        <View style={styles.openBox}>
          {sessionLines.length === 0 ? <Text style={styles.meta}>No sessions this month.</Text> : null}
          {people.map((person) => (
            <View key={person.who ?? "one"}>
              {people.length > 1 ? (
                <View style={styles.person}>
                  <Text style={styles.personName}>{person.who}</Text>
                  <Text style={styles.personTotal}>{sessionMoney(person.total, invoice.currency)}</Text>
                </View>
              ) : null}
              {person.lines.map((l) => {
                const style = KIND_STYLE[l.kind];
                const colour = themeText(style.colour);
                return (
                  <View key={`${l.id}-${l.role}`} style={[styles.line, { borderLeftColor: themeBg(style.colour) }]}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.when}>
                        {dayLabel(l.at)} · {clockLabel(l.at)}
                      </Text>
                      {l.kind !== "booked" ? (
                        <Text style={[styles.kind, { color: colour }]}>
                          {style.icon} {kindDetail(l.kind, l.notice_hours, { clientOk: l.client_ok, disputed: l.disputed, catchUp: l.catch_up, catchUpBooked: l.catch_up_booked })}
                        </Text>
                      ) : null}
                      {jointNote(l, invoice.currency) ? <Text style={styles.joint}>{jointNote(l, invoice.currency)}</Text> : null}
                      {l.cancelled_at ? (
                        <Text style={styles.small}>
                          Cancelled {dayLabel(l.cancelled_at)} at {clockLabel(l.cancelled_at)}
                          {l.by === "trainer" ? " by the coach" : ""}
                        </Text>
                      ) : null}
                      {l.note ? <Text style={styles.small}>"{l.note}"</Text> : null}
                      {l.proof ? (
                        <Pressable onPress={() => setProof(l)} hitSlop={8}>
                          <Text style={styles.proof}>See the message</Text>
                        </Pressable>
                      ) : null}
                    </View>
                    <Text style={[styles.amount, l.role === "diary" && styles.amountNone]}>
                      {l.role === "diary" ? (l.kind === "booked" ? "" : "–") : sessionMoney(l.amount, invoice.currency)}
                    </Text>
                  </View>
                );
              })}
            </View>
          ))}
          {owed?.length ? (
            <View style={styles.catchUps}>
              <Text style={styles.catchUpsText}>
                🔁 Catch-ups still owed: {owed.length}
                {" (your coach will book them with you, free)"}
              </Text>
            </View>
          ) : null}
          {rows.length ? null : <AwayBox invoice={invoice} />}
        </View>
      ) : null}

      <Text style={styles.key}>🔴 late cancellation or no-show (charged) · 🟢 cancelled in time · 🔁 catch-up (free) · 🔵 cancelled by coach</Text>

      <SessionProofModal
        path={proof?.proof ?? null}
        caption={proof ? `${dayLabel(proof.at)} ${clockLabel(proof.at)} session` : undefined}
        onClose={() => setProof(null)}
      />
    </View>
  );
}

const TONE: Record<RundownRow["tone"], string> = {
  plain: "#475569",
  green: "#22C55E",
  red: "#EF4444",
  blue: "#3B82F6",
  amber: "#FACC15",
  purple: "#A855F7",
  teal: "#14B8A6",
};

function AwayBox({ invoice }: { invoice: SessionInvoice }) {
  const lines = awayLines(invoice);
  if (!lines.length) return null;
  return (
    <View style={styles.awayBox}>
      <Text style={styles.awayTitle}>✈️ Away</Text>
      {lines.map((t, i) => (
        <Text key={`${i}-${t}`} style={styles.awayText}>
          {t}
        </Text>
      ))}
    </View>
  );
}

function Row({ label, value, strong, credit }: { label: string; value: string; strong?: boolean; credit?: boolean }) {
  return (
    <View style={styles.totalRow}>
      <Text style={[styles.totalLabel, strong && styles.strong]}>{label}</Text>
      <Text style={[styles.totalValue, credit && styles.creditText, strong && styles.strong]}>{value}</Text>
    </View>
  );
}

const styles = themedStyles({
  catchUps: { backgroundColor: "#3B2F0B", borderRadius: 8, padding: 10, marginTop: 4, marginBottom: 6, borderLeftWidth: 4, borderLeftColor: "#FACC15" },
  catchUpsText: { color: "#FDE68A", fontSize: 14, fontWeight: "700", lineHeight: 20 },
  title: { color: "#fff", fontSize: 20, fontWeight: "800" },
  meta: { color: "#94A3B8", fontSize: 13, marginTop: 4, marginBottom: 10 },
  warn: { backgroundColor: "#3B2F0B", borderRadius: 10, padding: 10, marginBottom: 10, gap: 4 },
  warnText: { color: "#FDE68A", fontSize: 13, lineHeight: 18 },
  line: { flexDirection: "row", gap: 10, backgroundColor: "#1E293B", borderRadius: 8, padding: 10, marginBottom: 6, borderLeftWidth: 4 },
  when: { color: "#fff", fontSize: 14, fontWeight: "700" },
  kind: { fontSize: 13, fontWeight: "600", marginTop: 2 },
  small: { color: "#94A3B8", fontSize: 12, marginTop: 2 },
  joint: { color: "#CBD5E1", fontSize: 12, marginTop: 2, fontWeight: "600" },
  proof: { color: BRAND_GOLD, fontSize: 13, fontWeight: "700", marginTop: 4 },
  amount: { color: "#fff", fontSize: 14, fontWeight: "700", minWidth: 64, textAlign: "right" },
  amountNone: { color: "#64748B" },
  big: { color: BRAND_GOLD, fontSize: 34, fontWeight: "900", marginTop: 2 },
  bigLabel: { color: "#94A3B8", fontSize: 13, marginBottom: 8 },
  sum: { backgroundColor: "#111A2E", borderWidth: 1, borderColor: BRAND_GOLD, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  sumLine: { height: 1, backgroundColor: "#334155", marginVertical: 5 },
  creditText: { color: "#86EFAC" },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, backgroundColor: "#1E293B", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 12, marginTop: 8, borderWidth: 1, borderColor: "#1E293B" },
  headOpen: { borderColor: BRAND_GOLD },
  headText: { color: "#fff", fontSize: 15, fontWeight: "800", flexShrink: 1 },
  headCount: { color: "#94A3B8", fontSize: 12, fontWeight: "600", textAlign: "right", flexShrink: 0 },
  openBox: { marginTop: 6 },
  rLine: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "#1E293B", borderRadius: 8, paddingVertical: 8, paddingHorizontal: 10, marginBottom: 5, borderLeftWidth: 4 },
  rDays: { color: "#fff", fontSize: 13, fontWeight: "700", width: 84 },
  rWho: { color: BRAND_GOLD, fontSize: 12, fontWeight: "700" },
  rText: { color: "#E2E8F0", fontSize: 13, lineHeight: 18 },
  rAfter: { color: "#94A3B8", fontSize: 12.5 },
  rAmount: { color: "#fff", fontSize: 13, fontWeight: "800", textAlign: "right" },
  totalRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 3 },
  totalLabel: { color: "#CBD5E1", fontSize: 14 },
  totalValue: { color: "#CBD5E1", fontSize: 14 },
  strong: { color: BRAND_GOLD, fontSize: 17, fontWeight: "800" },
  key: { color: "#64748B", fontSize: 12, marginTop: 10, lineHeight: 17 },
  awayBox: { backgroundColor: "#1E293B", borderRadius: 8, padding: 10, marginTop: 6, gap: 2 },
  awayTitle: { color: "#fff", fontSize: 14, fontWeight: "700", marginBottom: 2 },
  awayText: { color: "#CBD5E1", fontSize: 13 },
  person: { flexDirection: "row", justifyContent: "space-between", marginTop: 10, marginBottom: 6 },
  personName: { color: BRAND_GOLD, fontSize: 15, fontWeight: "800" },
  personTotal: { color: "#CBD5E1", fontSize: 14, fontWeight: "700" },
});
