import React, { useEffect, useMemo, useState } from "react";
import { Alert, Text, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Pressable from "@/components/Pressable";
import { BRAND_GOLD } from "@/lib/brand";
import { themedStyles } from "@/lib/theme";
import type { MaybeStopped, Who } from "@/lib/stoppedClients";

const KEY = "still-training-answers";
// Asked by itself once per app start; after "Not now" the card stays.
const asked = new Set<string>();

// A client's weekly times are all off but their name or invoice is still
// around: ask if they've stopped (GRIZZ, 2026-12-29: "we should get a message
// asking if we should clear them from the calendar and what we would like to
// do with her invoice").
export default function MaybeStoppedCard({ people, quiet, onYes }: { people: MaybeStopped[]; /** Another sheet is open: don't pop up over it. */ quiet: boolean; onYes: (who: Who) => void }) {
  const [still, setStill] = useState<string[] | null>(null);
  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((v) => setStill(v ? JSON.parse(v) : []))
      .catch(() => setStill([]));
  }, []);
  const show = useMemo(() => (still ? people.filter((p) => !still.includes(p.askId)) : []), [people, still]);

  const stillTraining = (p: MaybeStopped) => {
    const next = [...(still ?? []), p.askId].slice(-100);
    setStill(next);
    AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
  };
  const left = (p: MaybeStopped) =>
    [p.slots ? `their name in ${p.slots} slot${p.slots === 1 ? "" : "s"}` : "", p.invoices ? `${p.invoices} invoice${p.invoices === 1 ? "" : "s"} not sent` : ""].filter(Boolean).join(" and ");

  const next = quiet ? undefined : show.find((p) => !asked.has(p.askId));
  useEffect(() => {
    if (!next) return;
    // After the session sheet has closed, or iPhones drop the pop-up.
    const t = setTimeout(() => {
      asked.add(next.askId);
      const first = next.who.name.split(/\s+/)[0];
      Alert.alert(`Has ${first} stopped training with you?`, `Their weekly sessions are off, but there's still ${left(next)}. Clear them from your calendar and choose what happens to the invoice?`, [
        { text: "Not now", style: "cancel" },
        { text: "Still training", onPress: () => stillTraining(next) },
        { text: "Yes, stopped", onPress: () => onYes(next.who) },
      ]);
    }, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [next?.askId]);

  return (
    <>
      {show.map((p) => {
        const first = p.who.name.split(/\s+/)[0];
        return (
          <View key={p.askId} style={styles.card}>
            <Text style={styles.title}>🛑 Has {first} stopped training?</Text>
            <Text style={styles.meta}>Weekly sessions are off, but there's still {left(p)}.</Text>
            <View style={styles.buttons}>
              <Pressable style={styles.yes} onPress={() => onYes(p.who)}>
                <Text style={styles.yesText}>Yes, clear them</Text>
              </Pressable>
              <Pressable style={styles.no} onPress={() => stillTraining(p)}>
                <Text style={styles.noText}>Still training</Text>
              </Pressable>
            </View>
          </View>
        );
      })}
    </>
  );
}

const styles = themedStyles({
  card: { backgroundColor: "#1E293B", borderRadius: 12, padding: 12, marginBottom: 14, borderLeftWidth: 4, borderLeftColor: "#F59E0B" },
  title: { color: "#fff", fontWeight: "700", fontSize: 15 },
  meta: { color: "#94A3B8", fontSize: 12, marginTop: 4, lineHeight: 17 },
  buttons: { flexDirection: "row", gap: 8, marginTop: 10 },
  yes: { flex: 1, backgroundColor: BRAND_GOLD, borderRadius: 10, padding: 11, alignItems: "center" },
  yesText: { color: "#0F172A", fontWeight: "800", fontSize: 14 },
  no: { flex: 1, borderWidth: 1, borderColor: BRAND_GOLD, borderRadius: 10, padding: 11, alignItems: "center" },
  noText: { color: BRAND_GOLD, fontWeight: "700", fontSize: 14 },
});
