import React, { useEffect, useRef, useState } from "react";
import { View, Text, ActivityIndicator, Alert, Modal } from "react-native";
import Pressable from "@/components/Pressable";
import { ScrollView } from "@/components/ScrollView";
import TextInput from "@/components/TextInput";
import ModalSafeArea from "../../components/ModalSafeArea";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { AuthStackParamList } from "@/navigation/types";
import { supabase } from "@/lib/supabase";
import { friendlyAlert, isNetworkError } from "@/lib/network";
import type { JoinableTrainer, PackageType, PlanType } from "@/types/database";
import { normalizeJoinCode } from "@/lib/trainers";
import { retryIfIssuedInFuture } from "@/lib/clockSkew";
import TrainerLogo from "@/components/TrainerLogo";
import { useAuth } from "@/context/AuthContext";
import PasswordInput from "@/components/PasswordInput";
import CountryPicker from "@/components/CountryPicker";
import PrivacyPolicyContent, { PRIVACY_POLICY_VERSION } from "@/screens/auth/PrivacyPolicyContent";
import { themeText, themedStyles } from "@/lib/theme";
import { AI_CONSENT_FOOTNOTE, AI_CONSENT_TICK } from "@/lib/aiConsent";
import type * as ImagePicker from "expo-image-picker";
import AwardProfileFields from "@/components/award/AwardProfileFields";
import type { GoalDirection } from "@/lib/award";
import { saveAwardProfile } from "@/lib/awardUploads";

type Props = NativeStackScreenProps<AuthStackParamList, "Signup">;

const PLANS: { key: PlanType; label: string }[] = [
  { key: "intro_1mo", label: "1-month intro (once-off)" },
  { key: "sub_6mo", label: "6-month subscription" },
  { key: "sub_12mo", label: "12-month subscription (best rate)" },
];

const PACKAGES: { key: PackageType; label: string; description: string }[] = [
  { key: "training_only", label: "Training only", description: "Programming and check-ins on your training." },
  {
    key: "training_nutrition",
    label: "Training + Nutrition",
    description: "Training plus nutrition guidance.",
  },
  {
    key: "training_nutrition_lifestyle",
    label: "Training + Nutrition + Lifestyle",
    description: "Full coaching - training, nutrition, and lifestyle/stress management.",
  },
];

const TRAINING_PLACES: { key: "gym" | "home"; label: string; description: string }[] = [
  { key: "gym", label: "Gym", description: "Full gym with machines and free weights." },
  { key: "home", label: "Home", description: "Dumbbells, kettlebells, bands or just your bodyweight. Your workouts use home exercises." },
];

export default function SignupScreen({ navigation }: Props) {
  const { refreshProfile } = useAuth();
  const [name, setName] = useState("");
  const [emailText, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  // Country of residence, compulsory (GRIZZ 2026-11-19, 0231): decides Local or International prices.
  const [country, setCountry] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [plan, setPlan] = useState<PlanType>("intro_1mo");
  const [pkg, setPkg] = useState<PackageType>("training_only");
  const [trainingPlace, setTrainingPlace] = useState<"gym" | "home">("gym");
  const [consented, setConsented] = useState(false);
  // Optional, and never ticked for them (0260).
  const [aiConsent, setAiConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [policyVisible, setPolicyVisible] = useState(false);
  const [trainerCode, setTrainerCode] = useState("");
  const [trainer, setTrainer] = useState<JoinableTrainer | null>(null);
  const [checkingCode, setCheckingCode] = useState(false);
  // Trainer of the Half-Year (0194): a face photo and goal, only while it's switched on.
  const [awardOn, setAwardOn] = useState(false);
  const [facePhoto, setFacePhoto] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [faceConsent, setFaceConsent] = useState(false);
  const [goal, setGoal] = useState<GoalDirection | null>(null);
  useEffect(() => {
    supabase.rpc("award_signup_needs").then(({ data }) => setAwardOn(data === true));
  }, []);

  // Leaving the code box and tapping "Continue" can both look the code up at
  // once; they share one request so the client sees at most one alert.
  const pendingLookup = useRef<Promise<JoinableTrainer | null> | null>(null);
  const latestCode = useRef("");

  // Every client joins a specific trainer by the code that trainer gives them.
  // The database only resolves codes of approved trainers (0029). Editing the
  // code clears `trainer`, so a set `trainer` always matches the box.
  const lookUpTrainer = (): Promise<JoinableTrainer | null> => {
    if (trainer) return Promise.resolve(trainer);
    const code = normalizeJoinCode(trainerCode);
    if (!code) return Promise.resolve(null);
    if (pendingLookup.current) return pendingLookup.current;

    pendingLookup.current = (async () => {
      setCheckingCode(true);
      const { data, error } = await supabase.rpc("trainer_for_join_code", { p_code: code });
      setCheckingCode(false);
      pendingLookup.current = null;
      // The client changed the code while this was in flight.
      if (normalizeJoinCode(latestCode.current) !== code) return null;
      if (error) {
        Alert.alert("Couldn't check the code", "Check your internet connection and try again.");
        return null;
      }
      const found = data?.[0] ?? null;
      setTrainer(found);
      if (!found) Alert.alert("Code not found", "Check the trainer code with your trainer and try again.");
      return found;
    })();
    return pendingLookup.current;
  };

  const handleSignup = async () => {
    // Phone autofill often adds a space at the end; Supabase stores emails in lower case.
    const email = emailText.trim().toLowerCase();
    if (!name || !email || !password) {
      Alert.alert("Missing details", "Fill in your name, email, and a password.");
      return;
    }

    // Email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      Alert.alert("Invalid email", "Please enter a valid email address.");
      return;
    }

    if (!country) {
      Alert.alert("Where do you live?", "Tap the country you live in. Your trainer uses it to set your prices.");
      return;
    }

    // Password strength
    if (password.length < 8) {
      Alert.alert("Weak password", "Password must be at least 8 characters long.");
      return;
    }

    if (!consented) {
      Alert.alert(
        "Consent required",
        "You need to accept the privacy policy and consent to data processing before creating an account."
      );
      return;
    }

    if (awardOn) {
      if (!goal) {
        Alert.alert("Pick your main goal", "Lose fat, Build muscle or Maintain.");
        return;
      }
      if (!facePhoto) {
        Alert.alert("Face photo needed", "Add a clear photo of your face.");
        return;
      }
      if (!faceConsent) {
        Alert.alert("Consent needed", "Tick the box to agree to how your face photo is used.");
        return;
      }
    }

    const joined = await lookUpTrainer();
    if (!joined) {
      if (!normalizeJoinCode(trainerCode)) {
        Alert.alert("Trainer code needed", "Enter the code your trainer gave you.");
      }
      return;
    }

    setLoading(true);
    let { data: authData, error: authError } = await supabase.auth.signUp({ email, password });
    if (authError && /already registered/i.test(authError.message)) {
      // An earlier try made the login but dropped before the client details
      // were saved (no signal, app closed). With the same password, sign them
      // in and finish it, rather than locking them out of their own email.
      const retry = await supabase.auth.signInWithPassword({ email, password });
      if (!retry.error && retry.data.user) {
        const userId = retry.data.user.id;
        const { data: trainerRow } = await retryIfIssuedInFuture(() =>
          supabase.from("trainers").select("id").eq("id", userId).maybeSingle()
        );
        if (trainerRow) {
          setLoading(false);
          Alert.alert("Already a trainer", "This email is a trainer account. Log in instead.");
          return;
        }
        authData = { user: retry.data.user, session: retry.data.session };
        authError = null;
      }
    }
    if (authError || !authData.user) {
      setLoading(false);
      Alert.alert(...friendlyAlert("Couldn't sign up", authError, "Unknown error"));
      return;
    }
    // With "Confirm email" switched on in Supabase, signUp gives no session
    // (and a repeated signup is answered the same way), so the details below
    // would be refused. Try signing in; if the email still needs confirming,
    // say so plainly instead of showing a database error.
    // A repeated signup also hands back a made-up user id, so take the real
    // one from the sign-in.
    let userId = authData.user.id;
    if (!authData.session) {
      const retry = await supabase.auth.signInWithPassword({ email, password });
      if (retry.error && isNetworkError(retry.error)) {
        setLoading(false);
        Alert.alert(...friendlyAlert("Couldn't sign up", retry.error));
        return;
      }
      if (retry.error || !retry.data.session) {
        setLoading(false);
        Alert.alert(
          "Check your email",
          "We sent you a link to confirm your email. Tap it, then come back here and tap Continue again with the same details."
        );
        return;
      }
      userId = retry.data.session.user.id;
    }

    // access_status defaults to 'expired' at the database level and cannot
    // be set to anything else from here - see the "client inserts own
    // signup row" RLS policy in supabase/migrations/0001_init.sql. The
    // trainer flips it to 'active' after confirming EFT/PayPal payment.
    // A brand-new login can briefly be refused as "issued at future";
    // retryIfIssuedInFuture waits that out (see src/lib/clockSkew.ts).
    const { error: clientError } = await retryIfIssuedInFuture(() =>
      supabase.from("clients").insert({
        id: userId,
        trainer_id: joined.id,
        name,
        email,
        phone: phone || null,
        residence_country: country,
        plan_type: plan,
        package_type: pkg,
        training_place: trainingPlace,
        consent_accepted_at: new Date().toISOString(),
        privacy_policy_version: PRIVACY_POLICY_VERSION,
        ai_consent: aiConsent,
      })
    );

    // 23505: the details were already saved on an earlier try, so carry on.
    if (clientError && clientError.code !== "23505") {
      setLoading(false);
      Alert.alert(...friendlyAlert("Couldn't finish signup", clientError));
      return;
    }

    // The face photo and goal. If this fails (no signal) the Today tab asks again.
    if (awardOn && facePhoto) {
      await saveAwardProfile(userId, facePhoto, goal).catch(() => undefined);
    }

    // Now that the client row exists, this swaps signup for the payment
    // screen (PendingAccessScreen in RootNavigator), which shows this
    // trainer's payment details until they activate the client.
    await refreshProfile();
    setLoading(false);
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>Create your account</Text>
      <Text style={styles.label}>Trainer code</Text>
      <TextInput placeholderTextColor="#94A3B8"
        style={styles.input}
        placeholder="The code your trainer gave you"
        autoCapitalize="characters"
        autoCorrect={false}
        value={trainerCode}
        onChangeText={(text) => {
          setTrainerCode(text);
          latestCode.current = text;
          if (trainer) setTrainer(null);
        }}
        onBlur={() => {
          if (normalizeJoinCode(trainerCode) && !trainer) lookUpTrainer();
        }}
      />
      {checkingCode ? (
        <ActivityIndicator color={themeText("#22C55E")} style={{ marginBottom: 12 }} />
      ) : trainer ? (
        <View style={styles.trainerRow}>
          <TrainerLogo name={trainer.display_name} path={trainer.logo_path} size={44} />
          <Text style={styles.body}>
            You're joining <Text style={styles.trainerName}>{trainer.display_name}</Text>
          </Text>
        </View>
      ) : null}
      <Text style={styles.label}>Name and surname</Text>
      <TextInput placeholderTextColor="#94A3B8" style={styles.input} placeholder="e.g. Thabo Mokoena" autoCapitalize="words" value={name} onChangeText={setName} />
      <Text style={styles.label}>Email</Text>
      <TextInput placeholderTextColor="#94A3B8"
        style={styles.input}
        placeholder="you@example.com"
        autoCapitalize="none"
        keyboardType="email-address"
        value={emailText}
        onChangeText={setEmail}
      />
      <Text style={styles.label}>Phone number (optional)</Text>
      <TextInput placeholderTextColor="#94A3B8" style={styles.input} placeholder="e.g. 082 123 4567" keyboardType="phone-pad" value={phone} onChangeText={setPhone} />
      <Text style={styles.label}>Country you live in</Text>
      <CountryPicker value={country} onPick={setCountry} />
      <Text style={styles.label}>Password</Text>
      <PasswordInput placeholder="Choose a password" value={password} onChangeText={setPassword} />

      <Text style={styles.sectionHeading}>Choose your package</Text>
      {PACKAGES.map((p) => (
        <Pressable key={p.key} style={styles.packageRow} onPress={() => setPkg(p.key)}>
          <View style={[styles.radio, pkg === p.key && styles.radioSelected]} />
          <View style={{ flex: 1 }}>
            <Text style={styles.body}>{p.label}</Text>
            <Text style={styles.packageDescription}>{p.description}</Text>
          </View>
        </Pressable>
      ))}

      <Text style={styles.sectionHeading}>Where will you train?</Text>
      {TRAINING_PLACES.map((p) => (
        <Pressable key={p.key} style={styles.packageRow} onPress={() => setTrainingPlace(p.key)}>
          <View style={[styles.radio, trainingPlace === p.key && styles.radioSelected]} />
          <View style={{ flex: 1 }}>
            <Text style={styles.body}>{p.label}</Text>
            <Text style={styles.packageDescription}>{p.description}</Text>
          </View>
        </Pressable>
      ))}

      <Text style={styles.sectionHeading}>Choose your plan</Text>
      {PLANS.map((p) => (
        <Pressable key={p.key} style={styles.planRow} onPress={() => setPlan(p.key)}>
          <View style={[styles.radio, plan === p.key && styles.radioSelected]} />
          <Text style={styles.body}>{p.label}</Text>
        </Pressable>
      ))}

      {awardOn && (
        <AwardProfileFields
          photo={facePhoto}
          onPhoto={setFacePhoto}
          consented={faceConsent}
          onConsent={setFaceConsent}
          goal={goal}
          onGoal={setGoal}
        />
      )}

      <Pressable onPress={() => setPolicyVisible(true)}>
        <Text style={styles.policyLink}>Read the full privacy policy</Text>
      </Pressable>

      <Pressable style={styles.planRow} onPress={() => setConsented((c) => !c)}>
        <View style={[styles.checkbox, consented && styles.checkboxChecked]} />
        <Text style={styles.consentText}>
          I consent to my health-related data (sleep, alcohol, training videos, check-ins) being
          processed by {trainer ? trainer.display_name : "my trainer"} in line with the privacy policy, per
          POPIA.
        </Text>
      </Pressable>

      <Pressable
        style={styles.planRow}
        onPress={() => setAiConsent((c) => !c)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: aiConsent }}
      >
        <View style={[styles.checkbox, aiConsent && styles.checkboxChecked]} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.consentText, { flex: 0 }]}>{AI_CONSENT_TICK}</Text>
          <Text style={styles.packageDescription}>{AI_CONSENT_FOOTNOTE}</Text>
        </View>
      </Pressable>

      <Modal visible={policyVisible} animationType="slide" onRequestClose={() => setPolicyVisible(false)}>
        <ModalSafeArea style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Privacy Policy</Text>
            <Pressable onPress={() => setPolicyVisible(false)}>
              <Text style={styles.closeText}>Close</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ padding: 20 }}>
            <PrivacyPolicyContent
              trainer={trainer ? { name: trainer.display_name } : null}
            />
          </ScrollView>
        </ModalSafeArea>
      </Modal>

      <Pressable style={styles.button} onPress={handleSignup} disabled={loading}>
        {loading ? <ActivityIndicator color={themeText("#0F172A")} /> : <Text style={styles.buttonText}>Create my account</Text>}
      </Pressable>
      <Pressable onPress={() => navigation.navigate("Login")}>
        <Text style={styles.link}>Already have an account? Log in</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = themedStyles({
  container: { flexGrow: 1, justifyContent: "center", padding: 24, backgroundColor: "#0F172A" },
  title: { fontSize: 26, fontWeight: "700", color: "#fff", marginBottom: 16 },
  sectionHeading: { color: "#94A3B8", fontWeight: "600", marginTop: 16, marginBottom: 8 },
  body: { color: "#E2E8F0", fontSize: 14, lineHeight: 20, flexShrink: 1 },
  label: { color: "#CBD5E1", fontWeight: "600", marginBottom: 6 },
  trainerRow: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 12 },
  trainerName: { color: "#fff", fontWeight: "700" },
  input: {
    backgroundColor: "#1E293B",
    color: "#fff",
    borderRadius: 10,
    padding: 14,
    marginBottom: 12,
  },
  planRow: { flexDirection: "row", alignItems: "center", marginBottom: 12, gap: 10 },
  packageRow: { flexDirection: "row", alignItems: "flex-start", marginBottom: 14, gap: 10 },
  packageDescription: { color: "#94A3B8", fontSize: 12, marginTop: 2 },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: "#64748B" },
  radioSelected: { backgroundColor: "#22C55E", borderColor: "#22C55E" },
  checkbox: { width: 18, height: 18, borderRadius: 4, borderWidth: 2, borderColor: "#64748B" },
  checkboxChecked: { backgroundColor: "#22C55E", borderColor: "#22C55E" },
  consentText: { color: "#E2E8F0", fontSize: 13, lineHeight: 18, flex: 1 },
  policyLink: { color: "#D4AF37", fontSize: 13, fontWeight: "600", marginBottom: 12, textDecorationLine: "underline" },
  modalContainer: { flex: 1, backgroundColor: "#0F172A" },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 20,
  },
  modalTitle: { color: "#fff", fontSize: 20, fontWeight: "700" },
  closeText: { color: "#D4AF37", fontWeight: "600", fontSize: 15 },
  button: {
    backgroundColor: "#D4AF37",
    borderRadius: 10,
    padding: 14,
    alignItems: "center",
    marginTop: 16,
  },
  buttonText: { color: "#0F172A", fontWeight: "700", fontSize: 16 },
  link: { color: "#94A3B8", textAlign: "center", marginTop: 20, marginBottom: 20 },
});
