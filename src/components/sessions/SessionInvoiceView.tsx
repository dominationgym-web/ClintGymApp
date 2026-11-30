import React, { useState } from "react";
import { Text, View } from "react-native";
import Pressable from "@/components/Pressable";
import { BRAND_GOLD } from "@/lib/brand";
import { KIND_STYLE, awayLines, billingLabel, clockLabel, dayLabel, invoicePeople, jointNote, kindDetail, monthLabel, sessionMoney } from "@/lib/liveSessions";
import type { InvoiceLine, SessionInvoice } from "@/types/database";
import SessionProofModal from "@/components/sessions/SessionProofModal";
import { themeBg, themeText, themedStyles } from "@/lib/theme";
import { useCatchUpsOwed } from "@/lib/catchUpsOwedQuery";

// One month's invoice as a diary (GRIZZ, 2026-10-31: "a diary log of each
// last minute cancellation in red. 24 hour notice cancellation in green").
// Every session in order with its colour; tap 📸 to see the proof.
export default function SessionInvoiceView({ invoice, who }: { invoice: SessionInvoice; who: "trainer" | "client" }) {
  const [proof, setProof] = useState<InvoiceLine | null>(null);
  // One person, or everyone the client pays for, each with their own sessions and subtotal.
  const people = invoicePeople(invoice.lines);
  // Catch-ups still owed right now, so the client sees their coach knows
  // about them (GRIZZ 2026-11-30). Live, so it shows on sent invoices too.
  const owed = useCatchUpsOwed(invoice.trainer_id, invoice.client_id, invoice.client_id ? null : invoice.guest_name);
  const status =
    invoice.status === "paid" ? "✅ Paid" : invoice.status === "sent" ? (who === "client" ? "Not paid yet" : "Sent · not paid yet") : "Draft · not sent yet";

  return (
    <View>
      <Text style={styles.title}>{monthLabel(invoice.month)}</Text>
      <Text style={styles.meta}>
        {billingLabel(invoice.billing)} · {status}
      </Text>
      {owed?.length ? (
        <View style={styles.catchUps}>
          <Text style={styles.catchUpsText}>
            🔁 Catch-ups still owed: {owed.length}
            {who === "client" ? " (your coach will book them with you, free)" : " (free, still on your catch-up list)"}
          </Text>
        </View>
      ) : null}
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

      {invoice.lines.length === 0 ? <Text style={styles.meta}>No sessions this month.</Text> : null}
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
                  <Text style={[styles.kind, { color: colour }]}>
                    {style.icon} {kindDetail(l.kind, l.notice_hours, { clientOk: l.client_ok, disputed: l.disputed, catchUp: l.catch_up, catchUpBooked: l.catch_up_booked })}
                  </Text>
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

      {awayLines(invoice).length ? (
        <View style={styles.awayBox}>
          <Text style={styles.awayTitle}>✈️ Away</Text>
          {awayLines(invoice).map((t, i) => (
            <Text key={`${i}-${t}`} style={styles.awayText}>
              {t}
            </Text>
          ))}
        </View>
      ) : null}

      <View style={styles.totals}>
        <Row label="Sessions" value={sessionMoney(invoice.charged, invoice.currency)} />
        {invoice.credited ? <Row label="Credits" value={`-${sessionMoney(invoice.credited, invoice.currency)}`} /> : null}
        <Row label="Total" value={sessionMoney(invoice.total, invoice.currency)} strong />
      </View>
      <Text style={styles.key}>🔴 late cancellation or no-show (charged) · 🟢 cancelled in time (credited) · 🔁 catch-up instead of credit · 🔵 cancelled by coach</Text>

      <SessionProofModal
        path={proof?.proof ?? null}
        caption={proof ? `${dayLabel(proof.at)} ${clockLabel(proof.at)} session` : undefined}
        onClose={() => setProof(null)}
      />
    </View>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={styles.totalRow}>
      <Text style={[styles.totalLabel, strong && styles.strong]}>{label}</Text>
      <Text style={[styles.totalValue, strong && styles.strong]}>{value}</Text>
    </View>
  );
}

const styles = themedStyles({
  catchUps: { backgroundColor: "#3B2F0B", borderRadius: 8, padding: 10, marginBottom: 8, borderLeftWidth: 4, borderLeftColor: "#FACC15" },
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
  totals: { borderTopWidth: 1, borderTopColor: "#334155", marginTop: 8, paddingTop: 8 },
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
