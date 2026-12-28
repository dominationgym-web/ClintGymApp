import React, { useState } from "react";
import { ActivityIndicator, Alert, Text, View } from "react-native";
import Pressable from "@/components/Pressable";
import TextInput from "@/components/TextInput";
import { BRAND_GOLD } from "@/lib/brand";
import { supabase } from "@/lib/supabase";
import { invoiceChanges } from "@/lib/invoiceChanges";
import type { Rundown } from "@/lib/invoiceRundownQuery";
import { dayLabel, kindDetail, monthLabel, sessionMoney } from "@/lib/liveSessions";
import type { InvoiceExtra, InvoiceLine, SessionInvoice } from "@/types/database";
import { themeText, themedStyles } from "@/lib/theme";

const OFF_REASONS = ["Already paid", "Days away", "Discount"];
const ADD_REASONS = ["Extra session", "Owed from before", "Other"];

// One client's invoice changed by hand (GRIZZ 2026-12-28): some clients had
// already taken their December away days off what they paid, and January's
// invoice credited them again. Shown in place of the invoice, in its sheet.
export default function ChangeInvoice({
  invoice,
  clientName,
  rundown,
  onChanged,
  onBack,
}: {
  invoice: SessionInvoice;
  clientName: string;
  rundown: Rundown | null | undefined;
  onChanged: (inv: SessionInvoice) => void;
  onBack: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [showSessions, setShowSessions] = useState(false);
  const [sign, setSign] = useState<-1 | 1 | null>(null);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const first = clientName.split(" ")[0];
  const { credits, takenOff, charged } = invoiceChanges(invoice, rundown?.sessions ?? []);
  const extras = invoice.extras ?? [];
  const severalPeople = new Set(invoice.lines.map((l) => l.who ?? "")).size > 1;
  const show = (n: number) => sessionMoney(n, invoice.currency);

  const save = async (key: string, fn: () => PromiseLike<{ data: SessionInvoice | null; error: { message: string } | null }>) => {
    setBusy(key);
    const { data, error } = await fn();
    setBusy(null);
    if (error || !data) {
      Alert.alert("Couldn't change it", error?.message ?? "Please try again.");
      return false;
    }
    onChanged(data);
    return true;
  };
  const setOff = (key: string, ids: string[], off: boolean) =>
    save(key, () => supabase.rpc("set_sessions_off_invoice", { p_view: invoice.id, p_sessions: ids, p_off: off }));
  const saveExtras = (key: string, list: InvoiceExtra[]) => save(key, () => supabase.rpc("set_invoice_extras", { p_id: invoice.id, p_extras: list }));

  const addExtra = async () => {
    const n = Number(amount.replace(/\s/g, "").replace(",", ".").replace(/^[R$]/i, ""));
    if (!sign || !Number.isFinite(n) || n <= 0) return Alert.alert("Check the amount", "Type a number, like 600.");
    if (!reason.trim()) return Alert.alert("What's it for?", `Tap a reason or type your own. ${first} sees it on the invoice.`);
    if (await saveExtras("extra", [...extras, { id: "", label: reason.trim(), amount: sign * n }])) {
      setSign(null);
      setAmount("");
      setReason("");
    }
  };

  const line = (l: InvoiceLine, button: string, onPress: () => void) => (
    <View key={`${l.id}-${l.role}`} style={styles.row}>
      <View style={{ flex: 1 }}>
        <Text style={styles.rowTitle}>
          {dayLabel(l.at)}
          {severalPeople && l.who ? ` · ${l.who}` : ""}
        </Text>
        <Text style={styles.small}>
          {l.kind === "booked" ? "Booked" : kindDetail(l.kind, null)} · {l.role === "credit" ? "− " : ""}
          {show(Math.abs(Number(l.amount)))}
        </Text>
      </View>
      <SmallButton label={button} busy={busy === l.id} disabled={!!busy} onPress={onPress} />
    </View>
  );

  return (
    <View>
      <Pressable onPress={onBack} hitSlop={12}>
        <Text style={styles.back}>‹ Back to the invoice</Text>
      </Pressable>
      <Text style={styles.title}>
        Change {first}'s {monthLabel(invoice.month).split(" ")[0]} invoice
      </Text>
      <Text style={styles.big}>{show(Math.abs(Number(invoice.total)))}</Text>
      <Text style={styles.small}>
        {Number(invoice.total) < 0 ? "In credit" : "Total now"}
        {invoice.sent_at ? ` · already sent, so ${invoice.client_id ? `${first} sees the change in the app` : "send it to them again after changing it"}` : ""}
      </Text>

      {credits.length ? (
        <>
          <Text style={styles.heading}>Did {first} already take these off?</Text>
          <Text style={styles.small}>If they paid less for these days already, tap it. It comes off that month's invoice instead, so it isn't credited twice.</Text>
          {credits.length > 1 ? (
            <Pressable
              style={styles.outline}
              disabled={!!busy}
              onPress={() =>
                setOff(
                  "all",
                  credits.map((l) => l.id),
                  true
                )
              }
            >
              {busy === "all" ? <ActivityIndicator color={themeText(BRAND_GOLD)} /> : <Text style={styles.outlineText}>All {credits.length} already taken off</Text>}
            </Pressable>
          ) : null}
          {credits.map((l) => line(l, "Already taken off", () => setOff(l.id, [l.id], true)))}
        </>
      ) : null}

      {takenOff.length ? (
        <>
          <Text style={styles.heading}>Taken off</Text>
          {takenOff.map((t) => (
            <View key={t.id} style={styles.row}>
              <Text style={[styles.rowTitle, { flex: 1 }]}>
                {dayLabel(t.at)}
                {severalPeople && t.who ? ` · ${t.who}` : ""}
              </Text>
              <SmallButton label="Put back" busy={busy === t.id} disabled={!!busy} onPress={() => setOff(t.id, [t.id], false)} />
            </View>
          ))}
        </>
      ) : null}

      <Text style={styles.heading}>Your own amounts</Text>
      {extras.map((e) => (
        <View key={e.id} style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle}>{e.label}</Text>
            <Text style={styles.small}>
              {e.amount < 0 ? "− " : "+ "}
              {show(Math.abs(Number(e.amount)))}
            </Text>
          </View>
          <SmallButton
            label="Remove"
            busy={busy === e.id}
            disabled={!!busy}
            onPress={() =>
              saveExtras(
                e.id,
                extras.filter((x) => x.id !== e.id)
              )
            }
          />
        </View>
      ))}
      <View style={styles.pair}>
        {([-1, 1] as const).map((s) => (
          <Pressable
            key={s}
            style={[styles.outline, { flex: 1 }, sign === s && styles.on]}
            onPress={() => {
              setSign(sign === s ? null : s);
              setReason("");
            }}
          >
            <Text style={[styles.outlineText, sign === s && styles.onText]}>{s < 0 ? "➖ Take off" : "➕ Add"}</Text>
          </Pressable>
        ))}
      </View>
      {sign ? (
        <View style={styles.box}>
          <TextInput style={styles.input} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="Amount, like 600" accessibilityLabel="Amount" />
          <View style={styles.chips}>
            {(sign < 0 ? OFF_REASONS : ADD_REASONS).map((r) => (
              <Pressable key={r} style={[styles.chip, reason === r && styles.on]} onPress={() => setReason(r)}>
                <Text style={[styles.chipText, reason === r && styles.onText]}>{r}</Text>
              </Pressable>
            ))}
          </View>
          <TextInput style={styles.input} value={reason} onChangeText={setReason} maxLength={60} placeholder="Or type your own reason" accessibilityLabel="Reason" />
          <Pressable style={styles.button} onPress={addExtra} disabled={!!busy}>
            {busy === "extra" ? <ActivityIndicator color={themeText("#0F172A")} /> : <Text style={styles.buttonText}>{sign < 0 ? "Take it off" : "Add it"}</Text>}
          </Pressable>
        </View>
      ) : null}

      {charged.length ? (
        <>
          <Pressable style={styles.fold} onPress={() => setShowSessions(!showSessions)}>
            <Text style={styles.foldText}>Take a session off {showSessions ? "⌄" : "›"}</Text>
            <Text style={styles.small}>{charged.length} charged</Text>
          </Pressable>
          {showSessions ? charged.map((l) => line(l, "Take off", () => setOff(l.id, [l.id], true))) : null}
        </>
      ) : null}

      <Pressable style={styles.button} onPress={onBack}>
        <Text style={styles.buttonText}>Done</Text>
      </Pressable>
    </View>
  );
}

function SmallButton({ label, busy, disabled, onPress }: { label: string; busy: boolean; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable style={styles.smallButton} onPress={onPress} disabled={disabled}>
      {busy ? <ActivityIndicator color={themeText(BRAND_GOLD)} /> : <Text style={styles.smallButtonText}>{label}</Text>}
    </Pressable>
  );
}

const styles = themedStyles({
  back: { color: BRAND_GOLD, fontWeight: "700", fontSize: 15 },
  title: { color: "#fff", fontSize: 19, fontWeight: "800", marginTop: 12 },
  big: { color: BRAND_GOLD, fontSize: 32, fontWeight: "900", marginTop: 4 },
  small: { color: "#94A3B8", fontSize: 13, lineHeight: 18 },
  heading: { color: "#fff", fontSize: 16, fontWeight: "800", marginTop: 18, marginBottom: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: "#1E293B", borderRadius: 10, padding: 10, marginTop: 6 },
  rowTitle: { color: "#fff", fontSize: 14, fontWeight: "700" },
  smallButton: { borderWidth: 1, borderColor: BRAND_GOLD, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 9, minWidth: 80, alignItems: "center" },
  smallButtonText: { color: BRAND_GOLD, fontWeight: "700", fontSize: 13 },
  pair: { flexDirection: "row", gap: 10 },
  outline: { borderWidth: 1, borderColor: BRAND_GOLD, borderRadius: 10, padding: 11, alignItems: "center", marginTop: 8 },
  outlineText: { color: BRAND_GOLD, fontWeight: "700", fontSize: 14 },
  on: { backgroundColor: BRAND_GOLD, borderColor: BRAND_GOLD },
  onText: { color: "#0F172A" },
  box: { marginTop: 8 },
  input: { backgroundColor: "#1E293B", color: "#fff", borderRadius: 10, padding: 12, fontSize: 15, marginTop: 8, borderWidth: 1, borderColor: "#334155" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 },
  chip: { backgroundColor: "#1E293B", borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, borderWidth: 1, borderColor: "#334155" },
  chipText: { color: "#CBD5E1", fontWeight: "600", fontSize: 14 },
  fold: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: "#1E293B", borderRadius: 10, padding: 12, marginTop: 18 },
  foldText: { color: "#fff", fontSize: 15, fontWeight: "800" },
  button: { backgroundColor: BRAND_GOLD, borderRadius: 10, padding: 14, alignItems: "center", marginTop: 14 },
  buttonText: { color: "#0F172A", fontWeight: "800", fontSize: 15 },
});
