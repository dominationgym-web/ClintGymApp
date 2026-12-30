import React, { useState } from "react";
import { Alert, Modal, Switch, Text, View } from "react-native";
import ModalSafeArea from "@/components/ModalSafeArea";
import Pressable from "@/components/Pressable";
import { ScrollView } from "@/components/ScrollView";
import { useAuth } from "@/context/AuthContext";
import { AI_CONSENT_BODY } from "@/lib/aiConsent";
import { BRAND_GOLD } from "@/lib/brand";
import { supabase } from "@/lib/supabase";
import { themedStyles } from "@/lib/theme";
import PrivacyPolicyContent from "@/screens/auth/PrivacyPolicyContent";

// Profile › Account: the client's AI choice, and the privacy policy, which
// could only be read at sign-up before.
export default function PrivacySettings() {
  const { client, refreshProfile } = useAuth();
  const [saving, setSaving] = useState(false);
  const [policyOpen, setPolicyOpen] = useState(false);
  if (!client) return null;

  const change = async (yes: boolean) => {
    setSaving(true);
    const { error } = await supabase.from("clients").update({ ai_consent: yes }).eq("id", client.id);
    if (error) Alert.alert("Couldn't save", "Check your internet connection and try again.");
    else await refreshProfile();
    setSaving(false);
  };

  return (
    <View style={styles.box}>
      <View style={styles.row}>
        <Text style={styles.label}>Let AI help my coach</Text>
        <Switch
          value={client.ai_consent === true}
          onValueChange={change}
          disabled={saving}
          trackColor={{ true: BRAND_GOLD }}
          accessibilityLabel="Let AI help my coach"
        />
      </View>
      <Text style={styles.small}>{AI_CONSENT_BODY}</Text>
      <Pressable onPress={() => setPolicyOpen(true)} accessibilityRole="button">
        <Text style={styles.link}>Read the privacy policy</Text>
      </Pressable>
      <Modal visible={policyOpen} animationType="slide" onRequestClose={() => setPolicyOpen(false)}>
        <ModalSafeArea style={styles.modal}>
          <View style={styles.header}>
            <Text style={styles.title}>Privacy Policy</Text>
            <Pressable onPress={() => setPolicyOpen(false)} accessibilityRole="button">
              <Text style={styles.close}>Close</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ padding: 20 }}>
            <PrivacyPolicyContent />
          </ScrollView>
        </ModalSafeArea>
      </Modal>
    </View>
  );
}

const styles = themedStyles({
  box: { marginVertical: 12 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  label: { color: "#fff", fontWeight: "600", fontSize: 14, flexShrink: 1 },
  small: { color: "#94A3B8", fontSize: 12, lineHeight: 17, marginTop: 6 },
  link: { color: BRAND_GOLD, fontWeight: "600", fontSize: 13, marginTop: 12, textDecorationLine: "underline" },
  modal: { flex: 1, backgroundColor: "#0F172A" },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 20 },
  title: { color: "#fff", fontSize: 20, fontWeight: "700" },
  close: { color: BRAND_GOLD, fontWeight: "600", fontSize: 15 },
});
