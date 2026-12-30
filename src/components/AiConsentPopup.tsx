import React, { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Modal, Text, View } from "react-native";
import Pressable from "@/components/Pressable";
import { ScrollView } from "@/components/ScrollView";
import { useAuth } from "@/context/AuthContext";
import { AI_CONSENT_BODY, AI_CONSENT_FOOTNOTE, AI_CONSENT_TITLE } from "@/lib/aiConsent";
import { BRAND_GOLD } from "@/lib/brand";
import { popupOpen, setPopupOpen } from "@/lib/popupGate";
import { supabase } from "@/lib/supabase";
import { themedStyles } from "@/lib/theme";

// Clients who joined before the AI question was on the sign-up form are asked
// once. Yes and No are the same size, and closing it without answering leaves
// the AI off and asks again next time.
export default function AiConsentPopup() {
  const { client, refreshProfile } = useAuth();
  const [visible, setVisible] = useState(false);
  const [saving, setSaving] = useState(false);
  // null is "not asked"; undefined means the database doesn't have it yet.
  const ask = client?.ai_consent === null;
  const clientId = client?.id;

  useEffect(() => {
    if (!ask) return;
    // A moment after opening, so the day's other pop-ups go first.
    const t = setTimeout(() => {
      if (!popupOpen("aiConsent")) setVisible(true);
    }, 4000);
    return () => clearTimeout(t);
  }, [ask]);

  useEffect(() => {
    setPopupOpen("aiConsent", visible);
    return () => setPopupOpen("aiConsent", false);
  }, [visible]);

  if (!visible || !clientId) return null;

  const answer = async (yes: boolean) => {
    setSaving(true);
    const { error } = await supabase.from("clients").update({ ai_consent: yes }).eq("id", clientId);
    setSaving(false);
    if (error) {
      Alert.alert("Couldn't save", "Check your internet connection and try again.");
      return;
    }
    setVisible(false);
    await refreshProfile();
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => setVisible(false)}>
      <ScrollView contentContainerStyle={styles.backdrop}>
        <View style={styles.popup}>
          <Text style={styles.title}>{AI_CONSENT_TITLE}</Text>
          <Text style={styles.body}>{AI_CONSENT_BODY}</Text>
          {saving ? (
            <ActivityIndicator color={BRAND_GOLD} style={{ marginTop: 20 }} />
          ) : (
            <View style={styles.buttons}>
              <Pressable style={styles.button} onPress={() => answer(false)} accessibilityRole="button">
                <Text style={styles.buttonText}>No thanks</Text>
              </Pressable>
              <Pressable style={styles.button} onPress={() => answer(true)} accessibilityRole="button">
                <Text style={styles.buttonText}>Yes, I agree</Text>
              </Pressable>
            </View>
          )}
          <Text style={styles.footnote}>{AI_CONSENT_FOOTNOTE}</Text>
        </View>
      </ScrollView>
    </Modal>
  );
}

const styles = themedStyles({
  backdrop: { flexGrow: 1, backgroundColor: "rgba(0,0,0,0.75)", justifyContent: "center", padding: 20 },
  popup: { backgroundColor: "#0F172A", borderRadius: 16, padding: 22, borderWidth: 1.5, borderColor: BRAND_GOLD },
  title: { color: "#fff", fontSize: 22, fontWeight: "800", marginBottom: 10 },
  body: { color: "#CBD5E1", fontSize: 15, lineHeight: 21 },
  buttons: { flexDirection: "row", gap: 10, marginTop: 18 },
  button: { flex: 1, borderRadius: 10, padding: 14, alignItems: "center", borderWidth: 1.5, borderColor: BRAND_GOLD },
  buttonText: { color: "#fff", fontWeight: "700", fontSize: 15 },
  footnote: { color: "#94A3B8", fontSize: 12, lineHeight: 17, marginTop: 14 },
});
