import React, { useEffect, useState } from "react";
import { Text, View } from "react-native";
import Pressable from "@/components/Pressable";
import { BRAND_GOLD } from "@/lib/brand";
import MealPlanMaker from "@/components/MealPlanMaker";
import WeightUpdateCard from "@/components/WeightUpdateCard";
import type { Client } from "@/types/database";
import { themedStyles } from "@/lib/theme";
import { useStepBack } from "@/hooks/useStepBack";

// The trainer's Diet tab (GRIZZ, 2026-11-02: "we need to word this
// differently, very confusing"): two clear choices, each under a tap-to-open
// heading.
// 1. Daily Evolution works out the diet: the meal plan maker (0077, 0182,
//    0186). The client sees it under Nutrition and can swap foods, leave foods
//    out and put in their own meals.
// 2. The trainer works out their own diet, food by food (the diet planner,
//    0071). While it has meals in it, the client sees this one instead.
export default function ClientOwnMealPlan({
  client,
  trainerId,
  onDetailsSaved,
  ownPlan,
  ownPlanUnsaved,
  onOwnPlanUpdated,
}: {
  client: Client;
  trainerId: string;
  onDetailsSaved?: () => void;
  /** The diet planner, kept mounted so unsaved changes survive closing its heading. */
  ownPlan: React.ReactNode;
  /** Whether the diet planner has unsaved changes. */
  ownPlanUnsaved?: () => boolean;
  /** The saved diet planner week changed: load it again. */
  onOwnPlanUpdated?: () => void;
}) {
  const [open, setOpen] = useState<"de" | "own" | null>(null);
  // Once opened, the app's plan stays on the page (folded away, never
  // display:none) so closing it doesn't lose the setup half way through.
  const [deMounted, setDeMounted] = useState(false);
  // Bumped when the plan was updated for a new weight, so it loads again.
  const [deKey, setDeKey] = useState(0);
  useEffect(() => {
    if (open === "de") setDeMounted(true);
  }, [open]);
  // Phone Back closes what is open first, one step at a time.
  useStepBack(open !== null, () => setOpen(null));
  const first = client.name.trim().split(/\s+/)[0] || client.name;
  const toggle = (which: "de" | "own") => setOpen(open === which ? null : which);

  const heading = (which: "de" | "own", icon: string, title: string, detail: string) => (
    <Pressable
      style={styles.header}
      onPress={() => toggle(which)}
      accessibilityRole="button"
      accessibilityState={{ expanded: open === which }}
    >
      <Text style={styles.icon}>{icon}</Text>
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.detail}>{detail}</Text>
      </View>
      <Text style={styles.chevron}>{open === which ? "▲" : "▼"}</Text>
    </Pressable>
  );

  return (
    <View>
      <WeightUpdateCard
        client={client}
        trainerId={trainerId}
        hasUnsaved={ownPlanUnsaved}
        onUpdated={(kind) => (kind === "app" ? setDeKey((k) => k + 1) : onOwnPlanUpdated?.())}
      />
      <Text style={styles.intro}>How would you like to plan {first}'s diet? Pick one.</Text>
      <View style={styles.card}>
        {heading(
          "de",
          "🤖",
          `Let Daily Evolution work out ${first}'s diet`,
          "Two quick pages and the app builds the meals from their BMR and goal.",
        )}
        {deMounted && (
          <View style={open === "de" ? { marginTop: 12 } : styles.clipped}>
            <MealPlanMaker key={deKey} forTrainer={{ client, trainerId, onDetailsSaved, hidden: open !== "de" }} />
          </View>
        )}
      </View>
      <View style={styles.card}>
        {heading(
          "own",
          "✍️",
          `Work out your own diet for ${first}`,
          `Add each food yourself, day by day. ${first} sees this one while it has food in it.`,
        )}
        {/* Kept mounted (clipped, never display:none) so unsaved foods aren't lost. */}
        <View style={open === "own" ? { marginTop: 12 } : styles.clipped}>{ownPlan}</View>
      </View>
    </View>
  );
}

const styles = themedStyles({
  intro: { color: "#CBD5E1", fontSize: 14, fontWeight: "700", marginBottom: 10 },
  card: { backgroundColor: "#1E293B", borderRadius: 12, padding: 14, marginBottom: 12 },
  header: { flexDirection: "row", alignItems: "center", gap: 10 },
  icon: { fontSize: 24 },
  title: { color: "#fff", fontSize: 16, fontWeight: "800" },
  detail: { color: "#94A3B8", fontSize: 13, lineHeight: 18, marginTop: 2 },
  chevron: { color: BRAND_GOLD, fontSize: 14 },
  clipped: { height: 0, overflow: "hidden" },
});
