import React, { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Text, View } from "react-native";
import Pressable from "@/components/Pressable";
import { MEAL_PLAN_READY_MESSAGE } from "@/components/MealPlanMaker";
import { BRAND_GOLD } from "@/lib/brand";
import { normaliseWeek } from "@/lib/dietPlan";
import { supabase } from "@/lib/supabase";
import { themeText, themedStyles } from "@/lib/theme";
import { planForWeight, scaleWeek, weightUpdate } from "@/lib/weightUpdate";
import type { Client, ClientDietPlan, ClientMealPlan } from "@/types/database";

// At the top of the trainer's Diet tab once the client's weight is 2 kg or
// more from the one their meals were made for (GRIZZ, 2026-12-23). The BMR and
// calories are already on the new weight (0253); the meals change only when
// the trainer taps Update the plan.
export default function WeightUpdateCard({
  client,
  trainerId,
  hasUnsaved,
  onUpdated,
}: {
  client: Client;
  trainerId: string;
  /** Foods in the diet planner that aren't saved yet: updating would lose them. */
  hasUnsaved?: () => boolean;
  /** The saved plan changed: load it again below. */
  onUpdated: (kind: "app" | "own") => void;
}) {
  const [plan, setPlan] = useState<ClientMealPlan | null>(null);
  const [coach, setCoach] = useState<ClientDietPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<number | null>(null);
  const [told, setTold] = useState(false);
  const first = client.name.trim().split(/\s+/)[0] || client.name;
  const weight = client.intake_responses?.weight_kg;

  const read = async () => {
    const [m, d] = await Promise.all([
      supabase.from("client_meal_plans").select("*").eq("client_id", client.id).maybeSingle(),
      supabase.from("client_diet_plans").select("*").eq("client_id", client.id).maybeSingle(),
    ]);
    if (m.error || d.error) return null;
    return { plan: m.data as ClientMealPlan | null, coach: d.data as ClientDietPlan | null };
  };

  useEffect(() => {
    let live = true;
    read().then((r) => {
      if (!live || !r) return;
      setPlan(r.plan);
      setCoach(r.coach);
    });
    return () => {
      live = false;
    };
  }, [client.id, weight]);

  const change = weightUpdate(client, plan, coach);

  const finish = async (update: boolean) => {
    if (update && change?.kind === "own" && hasUnsaved?.())
      return Alert.alert("Save your changes first", `You have changes to ${first}'s diet that aren't saved. Save them, then update the plan.`);
    setBusy(true);
    // Read again: the client may have swapped a food since this page opened.
    const now = await read();
    const c = now && weightUpdate(client, now.plan, now.coach);
    if (!now) {
      setBusy(false);
      return Alert.alert("Couldn't load the plan", "Check your signal, then try again.");
    }
    if (!c) {
      setPlan(now.plan);
      setCoach(now.coach);
      return setBusy(false);
    }
    const stamp = new Date().toISOString();
    let error: { message: string } | null;
    if (c.kind === "own") {
      const days = scaleWeek(normaliseWeek(now.coach!.days), c.toKcal / c.fromKcal);
      ({ error } = await supabase
        .from("client_diet_plans")
        .update({ meals_weight_kg: c.toKg, ...(update ? { days, updated_at: stamp } : {}) })
        .eq("client_id", client.id));
    } else {
      const next = planForWeight(now.plan!, c.targets!, c.toKg);
      ({ error } = await supabase
        .from("client_meal_plans")
        .update(
          update
            ? {
                targets: next.targets,
                training_day: next.training_day,
                rest_day: next.rest_day,
                week: next.week,
                meals_weight_kg: c.toKg,
                updated_at: stamp,
              }
            : { meals_weight_kg: c.toKg },
        )
        .eq("client_id", client.id));
    }
    setBusy(false);
    if (error) return Alert.alert("Couldn't save the plan", error.message);
    setPlan(null);
    setCoach(null);
    if (update) {
      setDone(c.toKcal);
      onUpdated(c.kind);
    }
  };

  const tell = async () => {
    setBusy(true);
    const { error } = await supabase
      .from("coach_messages")
      .insert({ client_id: client.id, trainer_id: trainerId, body: MEAL_PLAN_READY_MESSAGE });
    setBusy(false);
    if (error) return Alert.alert(`Couldn't tell ${first}`, error.message);
    setTold(true);
  };

  if (done !== null) {
    return (
      <View style={styles.card}>
        <Text style={styles.title}>✓ {first}'s plan is updated</Text>
        <Text style={styles.text}>The meals are now set for {done.toLocaleString()} calories a day.</Text>
        <Pressable style={[styles.button, styles.secondary]} onPress={tell} disabled={busy || told}>
          <Text style={styles.secondaryText}>{told ? `Sent ✓ ${first} was told` : `Tell ${first} their meal plan is ready`}</Text>
        </Pressable>
      </View>
    );
  }
  if (!change) return null;

  const moved = Math.round((change.toKg - change.fromKg) * 10) / 10;
  const row = (label: string, from: number, to: number, unit: string) => (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>
        {from.toLocaleString()} → <Text style={styles.rowNew}>{to.toLocaleString()}</Text> {unit}
      </Text>
    </View>
  );

  return (
    <View style={styles.card}>
      <Text style={styles.title}>
        ⚖️ {first} is {moved < 0 ? "down" : "up"} {Math.abs(moved)} kg
      </Text>
      {row("Weight", change.fromKg, change.toKg, "kg")}
      {row("BMR", change.fromBmr, change.toBmr, "kcal")}
      {row("Calories a day", change.fromKcal, change.toKcal, "kcal")}
      {change.targets && change.fromProtein != null && change.targets.protein !== change.fromProtein ? row("Protein a day", change.fromProtein, change.targets.protein, "g") : null}
      {change.warning && <Text style={styles.warning}>⚠️ {change.warning}</Text>}
      <Text style={styles.text}>Same foods, new amounts. The meals stay as they are until you tap Update.</Text>
      <Pressable style={[styles.button, styles.primary]} onPress={() => finish(true)} disabled={busy}>
        {busy ? <ActivityIndicator color={themeText("#0F172A")} /> : <Text style={styles.primaryText}>Update the plan</Text>}
      </Pressable>
      <Pressable style={[styles.button, styles.secondary]} onPress={() => finish(false)} disabled={busy}>
        <Text style={styles.secondaryText}>Leave it as it is</Text>
      </Pressable>
    </View>
  );
}

const styles = themedStyles({
  card: { backgroundColor: "#1E293B", borderRadius: 12, borderLeftWidth: 4, borderLeftColor: BRAND_GOLD, padding: 14, marginBottom: 14 },
  title: { color: "#fff", fontSize: 16, fontWeight: "800", marginBottom: 8 },
  row: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 4 },
  rowLabel: { color: "#94A3B8", fontSize: 14 },
  rowValue: { color: "#CBD5E1", fontSize: 14 },
  rowNew: { color: "#fff", fontWeight: "800" },
  text: { color: "#CBD5E1", fontSize: 13, lineHeight: 18, marginTop: 6 },
  warning: { color: "#F87171", fontSize: 13, lineHeight: 18, marginTop: 6 },
  button: { borderRadius: 10, paddingVertical: 12, alignItems: "center", marginTop: 10 },
  primary: { backgroundColor: BRAND_GOLD },
  primaryText: { color: "#0F172A", fontWeight: "800" },
  secondary: { backgroundColor: "#334155" },
  secondaryText: { color: "#fff", fontWeight: "700" },
});
