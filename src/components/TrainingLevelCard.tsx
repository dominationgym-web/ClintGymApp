import React, { useState } from "react";
import { ActivityIndicator, Alert, Text, View } from "react-native";
import Pressable from "@/components/Pressable";
import { supabase } from "@/lib/supabase";
import { BRAND_GOLD } from "@/lib/brand";
import { TRAINING_LEVELS, levelLabel, suggestLevel, type TrainingLevel } from "@/lib/foundation";
import { themeBorder, themeText, themedStyles } from "@/lib/theme";
import type { Client } from "@/types/database";

// The client's training level at the top of their Overview (GRIZZ,
// 2026-10-14), and since 2026-12-05 the trainer decides it: "some clients put
// themselves as beginner when they're intermediate ... the app suggests, but
// trainer decides". Until the trainer confirms, it's the app's suggestion
// from the intake answers. Picking a level stamps training_level_set_at, and
// everything that goes by level (best-fit programs, foundation offer, weeks
// without sets to failure, drop-set rounds) follows the trainer's pick.

const LOOK: Record<TrainingLevel, { emoji: string; color: string }> = {
  never: { emoji: "🌱", color: "#22C55E" },
  beginner: { emoji: "🌱", color: "#22C55E" },
  intermediate: { emoji: "💪", color: "#F59E0B" },
  advanced: { emoji: "🔥", color: "#EF4444" },
};

export default function TrainingLevelCard({
  client,
  onChanged,
}: {
  client: Pick<Client, "id" | "name" | "training_level" | "training_level_set_at" | "intake_responses">;
  onChanged: (change: Partial<Client>) => void;
}) {
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const level = client.training_level;
  const confirmed = !!client.training_level_set_at;
  const suggestion = suggestLevel(client.intake_responses);
  const look = (level && LOOK[level]) || { emoji: "❔", color: "#64748B" };
  const firstName = client.name.split(" ")[0];

  const save = async (next: TrainingLevel) => {
    setBusy(true);
    const change = { training_level: next, training_level_set_at: new Date().toISOString() };
    const { error } = await supabase.from("clients").update(change).eq("id", client.id);
    setBusy(false);
    if (error) return Alert.alert("Couldn't save the level", error.message);
    setPicking(false);
    onChanged(change);
  };

  // Under the level: where it came from. The app's reason while it's a
  // suggestion; once the trainer picked, only if the app thought otherwise.
  const source = !level
    ? "No intake answers yet"
    : !confirmed
      ? `App's suggestion · ${suggestion?.why ?? "from their intake form"}`
      : suggestion && suggestion.level !== level
        ? `Set by you · the app suggested ${levelLabel(suggestion.level)}`
        : "Set by you ✓";

  return (
    <View style={[styles.card, { borderColor: !confirmed && level ? BRAND_GOLD : themeBorder(look.color) }]}>
      <View style={styles.row}>
        <Text style={styles.emoji}>{look.emoji}</Text>
        <View style={{ flex: 1 }}>
          <Text style={styles.kicker}>TRAINING LEVEL</Text>
          <Text style={[styles.name, { color: themeText(look.color) }]}>{levelLabel(level)}</Text>
          <Text style={styles.source}>{source}</Text>
        </View>
      </View>

      {!picking ? (
        <View style={styles.buttons}>
          {level && !confirmed && (
            <Pressable style={styles.primary} onPress={() => save(level)} disabled={busy}>
              {busy ? <ActivityIndicator color={themeText("#0F172A")} /> : <Text style={styles.primaryText}>✓ Confirm</Text>}
            </Pressable>
          )}
          <Pressable style={styles.secondary} onPress={() => setPicking(true)} disabled={busy}>
            <Text style={styles.secondaryText}>Change level</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <Text style={styles.hint}>
            Best-fit programs, the foundation offer and the weeks without sets to failure follow this. You can still give {firstName} any program.
          </Text>
          <View style={styles.choices}>
            {TRAINING_LEVELS.map((l) => {
              const on = l.key === level;
              return (
                <Pressable key={l.key} style={[styles.choice, on && styles.choiceOn]} onPress={() => save(l.key)} disabled={busy}>
                  <Text style={[styles.choiceText, on && styles.choiceTextOn]}>
                    {LOOK[l.key].emoji} {l.label}
                  </Text>
                  {suggestion?.level === l.key && <Text style={[styles.tag, on && styles.choiceTextOn]}>App's pick</Text>}
                </Pressable>
              );
            })}
          </View>
          <Pressable onPress={() => setPicking(false)} hitSlop={8} style={{ alignSelf: "center", marginTop: 10 }}>
            <Text style={styles.cancel}>Cancel</Text>
          </Pressable>
        </>
      )}
    </View>
  );
}

const styles = themedStyles({
  card: { backgroundColor: "#1E293B", borderRadius: 12, borderWidth: 1.5, padding: 14, marginBottom: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  emoji: { fontSize: 30 },
  kicker: { color: "#94A3B8", fontSize: 11, fontWeight: "800", letterSpacing: 1.2 },
  name: { fontSize: 20, fontWeight: "800", marginTop: 1 },
  source: { color: "#CBD5E1", fontSize: 13, marginTop: 2 },
  buttons: { flexDirection: "row", gap: 10, marginTop: 12 },
  primary: { flex: 1, backgroundColor: BRAND_GOLD, borderRadius: 10, paddingVertical: 11, alignItems: "center" },
  primaryText: { color: "#0F172A", fontWeight: "800", fontSize: 15 },
  secondary: { flex: 1, borderWidth: 1, borderColor: "#475569", borderRadius: 10, paddingVertical: 11, alignItems: "center" },
  secondaryText: { color: "#E2E8F0", fontWeight: "700", fontSize: 15 },
  hint: { color: "#94A3B8", fontSize: 13, lineHeight: 18, marginTop: 12 },
  choices: { gap: 8, marginTop: 10 },
  choice: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#0F172A",
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  choiceOn: { backgroundColor: BRAND_GOLD },
  choiceText: { color: "#E2E8F0", fontWeight: "700", fontSize: 15 },
  choiceTextOn: { color: "#0F172A" },
  tag: { color: BRAND_GOLD, fontSize: 12, fontWeight: "800" },
  cancel: { color: "#94A3B8", fontWeight: "700", fontSize: 14 },
});
