import React from "react";
import { Text, View } from "react-native";
import Pressable from "@/components/Pressable";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { TrainerStackParamList } from "@/navigation/types";
import { BRAND_GOLD } from "@/lib/brand";
import { findArea, PAIN_RULE, stabilityAreasFor } from "@/lib/stability";
import { themedStyles } from "@/lib/theme";

// When a client reports an injury or pain (check-in or intake), remind the
// trainer what to check before training that area. Trainers can't diagnose or
// treat injuries, so the red flags come first (review 2026-10-18). It pointed
// to the rehab programs until those went off for the store launch (REHAB_ON).
export default function RehabSuggestion({ clientName, texts }: { clientName: string; texts: (string | null | undefined)[] }) {
  const navigation = useNavigation<NativeStackNavigationProp<TrainerStackParamList>>();
  const areas = stabilityAreasFor(...texts);
  return (
    <View style={styles.card}>
      <Text style={styles.title}>Pain and injury check</Text>
      <Text style={styles.flags}>
        First check for red flags: pain at night or at rest, numbness or tingling, swelling, pain after a fall or accident, pain above about 7 out of 10, fever or feeling unwell, or pain that isn't improving after 2 weeks. Any of these, a fresh injury (the last 1-2 weeks) or anything after surgery: {clientName} sees a doctor, physio or biokineticist first.
      </Text>
      <Text style={styles.text}>None of those? Train around it: swap exercises that bother it, and use a lighter load or a shorter range.</Text>
      {areas.map((area) => (
        <Pressable key={area} style={styles.button} onPress={() => navigation.navigate("Stability", { area })} accessibilityRole="button">
          <Text style={styles.buttonText}>{`${findArea(area).icon} ${findArea(area).title}: when to stop and see a doctor ›`}</Text>
        </Pressable>
      ))}
      <Text style={styles.hint}>Pain rule: {PAIN_RULE}</Text>
    </View>
  );
}

const styles = themedStyles({
  card: { backgroundColor: "#0F172A", borderRadius: 10, padding: 10, margin: 6, marginTop: 2, borderLeftWidth: 3, borderLeftColor: BRAND_GOLD },
  title: { color: BRAND_GOLD, fontWeight: "800", fontSize: 14 },
  text: { color: "#E2E8F0", fontSize: 13, marginTop: 4, lineHeight: 18 },
  button: { backgroundColor: "#1E293B", borderRadius: 8, paddingVertical: 9, paddingHorizontal: 10, marginTop: 8 },
  buttonText: { color: BRAND_GOLD, fontWeight: "700", fontSize: 14 },
  flags: { color: "#FCA5A5", fontSize: 13, marginTop: 4, lineHeight: 18 },
  hint: { color: "#94A3B8", fontSize: 12, marginTop: 8 },
});
