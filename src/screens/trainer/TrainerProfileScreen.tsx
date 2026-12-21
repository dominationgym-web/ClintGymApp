import React, { useEffect, useState } from "react";
import AppUpdateLine from "@/components/AppUpdateLine";
import {
  ActivityIndicator,
  Alert,
  Share,
  Switch,
  Text,
  View,
} from "react-native";
import Pressable from "@/components/Pressable";
import { ScrollView } from "@/components/ScrollView";
import TextInput from "@/components/TextInput";
import * as ImagePicker from "expo-image-picker";
import { File } from "expo-file-system";
import { useAuth } from "@/context/AuthContext";
import { BRAND_GOLD } from "@/lib/brand";
import { supabase } from "@/lib/supabase";
import { myPlanPrices } from "@/lib/myPlanPrices";
import CopyCodeButton from "@/components/CopyCodeButton";
import { avatarContentType } from "@/lib/avatars";
import {
  EFT_FIELDS,
  REFERRAL_DISCOUNT_PERCENT,
  REFERRALS_PER_FREE_MONTH,
  REFERRAL_WAIT_MONTHS,
  TRAINER_LOGO_BUCKET,
  type ReferralProgress,
  logoStoragePath,
  referralRewards,
  referralStatusLabel,
  trainerDisplayName,
  trialDaysLeft,
  trialLabel,
} from "@/lib/trainers";
import { todayIso } from "@/lib/dates";
import TrainerLogo from "@/components/TrainerLogo";
import ClientAvatar from "@/components/ClientAvatar";
import DeleteAccountButton from "@/components/DeleteAccountButton";
import ChangePasswordButton from "@/components/ChangePasswordButton";
import TrainerPlanCard from "@/components/TrainerPlanCard";
import CancelSubscription from "@/components/CancelSubscription";
import TrainerIncome from "@/components/TrainerIncome";
import MyTraining from "@/components/MyTraining";
import OwnerChallenges from "@/components/OwnerChallenges";
import FoldSection from "@/components/FoldSection";
import ThemePicker from "@/components/ThemePicker";
import AppLockSettings, { appLockSummary } from "@/components/AppLockSettings";
import { useAppLock } from "@/lib/appLock";
import UnitsPicker, { UNITS_HINT } from "@/components/UnitsPicker";
import {
  money,
  referralCreditUseLine,
  referralCreditValue,
  trainerCurrency,
} from "@/lib/billing";
import type { BillingPrices, EftDetails, Units } from "@/types/database";
import { themeBg, themeBorder, themeText, themedStyles } from "@/lib/theme";
import { onGuideOpen, takeGuideOpen } from "@/lib/setupGuide";
import { toast } from "@/lib/toast";

type TabKey = "code" | "train" | "income" | "refer" | "challenges";

// One list of tap-to-open headings instead of a row of tabs at the top
// (app review, GRIZZ 2026-12-21): Code & logo, My training, Income, Plan &
// refer (Challenges for the owner), then the settings headings. One open at a time.

// A trainer's own setup (0029): the code their clients sign up with, the logo
// their clients see, and the payment details shown after a client signs up.
type SettingKey =
  | "details"
  | "payments"
  | "units"
  | "theme"
  | "lock"
  | "account";
let lastOpenSetting: SettingKey | null = null;

export default function TrainerProfileScreen() {
  const { trainer, refreshProfile, signOut } = useAuth();
  const appLock = useAppLock();
  const [businessName, setBusinessName] = useState(
    trainer?.business_name ?? "",
  );
  const [phone, setPhone] = useState(trainer?.phone ?? "");
  const [popWhatsapp, setPopWhatsapp] = useState(trainer?.pop_whatsapp ?? "");
  const [eft, setEft] = useState<EftDetails>(trainer?.eft_details ?? {});
  const [intlPay, setIntlPay] = useState(trainer?.intl_payment_details ?? "");
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  // The picked picture, shown the moment it's saved (GRIZZ, 2026-10-21: a
  // trainer's new logo saved but the screen kept showing the old one).
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [tab, setTabState] = useState<TabKey | null>(null);
  // The Evolution guide's Show me opens Income, How your clients pay you, or Code & logo.
  useEffect(() => {
    const take = () => {
      if (takeGuideOpen("income")) setTab("income");
      else if (takeGuideOpen("logo")) setTab("code");
      else if (takeGuideOpen("payments")) {
        setTabState(null);
        lastOpenSetting = "payments";
        setOpenSetting("payments");
      }
    };
    take();
    return onGuideOpen(take);
  }, []);
  // Starts on the last open fold, so switching light/dark (which redraws the page) keeps it open.
  const [openSetting, setOpenSetting] = useState<SettingKey | null>(
    lastOpenSetting,
  );
  const toggleSetting = (key: SettingKey) => {
    lastOpenSetting = openSetting === key ? null : key;
    setOpenSetting(lastOpenSetting);
    if (lastOpenSetting) setTabState(null);
  };
  // Opening one of the top headings closes any open setting, and the other way round.
  function setTab(key: TabKey) {
    lastOpenSetting = null;
    setOpenSetting(null);
    setTabState(key);
  }
  const toggleTab = (key: TabKey) =>
    tab === key ? setTabState(null) : setTab(key);
  // Trainers who signed up with this trainer's code (0060).
  const [referrals, setReferrals] = useState<ReferralProgress[]>([]);
  const [prices, setPrices] = useState<BillingPrices | null>(null);

  useEffect(() => {
    if (!trainer || trainer.is_owner) return;
    supabase
      .rpc("my_referral_progress")
      .then(({ data }) => setReferrals(data ?? []));
    myPlanPrices(trainer.id).then(setPrices);
  }, [trainer?.id, tab]);

  if (!trainer) return null;
  // The owner has no plan or referrals. Their tracker across all trainers
  // (0105) is under Trainers → Billing, with the rest of the money.
  const today = todayIso();
  const trial = trialLabel(trainer.trial_ends_at, today);
  const trialLeft = trialDaysLeft(trainer.trial_ends_at, today);
  const rewards = referralRewards(
    referrals.filter((r) => r.counted).length,
    trainer.referral_credits_used,
  );

  const shareReferral = () =>
    Share.share({
      message: `I coach my clients on the Daily Evolution app. Sign up as a trainer and enter my referral code ${trainer.join_code} to get a free 30-day trial.`,
    });
  const displayName = trainerDisplayName(trainer);

  const shareCode = () =>
    Share.share({
      message: `Join me on the Daily Evolution app. When you sign up, enter my trainer code: ${trainer.join_code}`,
    });

  const uploadLogo = async (asset: ImagePicker.ImagePickerAsset) => {
    setUploadingLogo(true);
    try {
      const body = await new File(asset.uri).arrayBuffer();
      const path = logoStoragePath(trainer.id, asset.mimeType);
      const { error: uploadError } = await supabase.storage
        .from(TRAINER_LOGO_BUCKET)
        .upload(path, body, { contentType: avatarContentType(asset.mimeType) });
      if (uploadError) throw uploadError;

      const { error: updateError } = await supabase
        .from("trainers")
        .update({ logo_path: path })
        .eq("id", trainer.id);
      if (updateError) {
        await supabase.storage.from(TRAINER_LOGO_BUCKET).remove([path]);
        throw updateError;
      }
      if (trainer.logo_path && trainer.logo_path !== path) {
        await supabase.storage
          .from(TRAINER_LOGO_BUCKET)
          .remove([trainer.logo_path]);
      }
      setLogoPreview(asset.uri);
      await refreshProfile();
      Alert.alert(
        "✓ Logo saved",
        "Your clients see it on their Profile tab and when they sign up.",
      );
    } catch (err) {
      Alert.alert(
        "Couldn't save logo",
        err instanceof Error ? err.message : "Please try again.",
      );
    } finally {
      setUploadingLogo(false);
    }
  };

  const pickLogo = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        "Permission needed",
        "Allow photo access to choose your logo.",
      );
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
    });
    if (result.canceled || !result.assets?.[0]) return;
    await uploadLogo(result.assets[0]);
  };

  const save = async () => {
    setSaving(true);
    const cleanEft: EftDetails = {};
    for (const { key } of EFT_FIELDS) {
      const value = (eft[key] ?? "").trim();
      if (value) cleanEft[key] = value;
    }
    const { error } = await supabase
      .from("trainers")
      .update({
        business_name: businessName.trim() || null,
        phone: phone.trim() || null,
        pop_whatsapp: popWhatsapp.trim() || null,
        eft_details: cleanEft,
        intl_payment_details: intlPay.trim() || null,
      })
      .eq("id", trainer.id);
    setSaving(false);
    if (error) {
      Alert.alert("Couldn't save", error.message);
      return;
    }
    await refreshProfile();
    toast("Saved", "Your profile is up to date.");
  };

  const saveUnits = async (units: Units) => {
    if (units === (trainer.units ?? "metric")) return;
    const { error } = await supabase
      .from("trainers")
      .update({ units })
      .eq("id", trainer.id);
    if (error) {
      Alert.alert("Couldn't save", error.message);
      return;
    }
    await refreshProfile();
  };

  const togglePlanningReminders = async (on: boolean) => {
    const { error } = await supabase
      .from("trainers")
      .update({ planning_reminders: on })
      .eq("id", trainer.id);
    if (error) {
      Alert.alert("Couldn't save", error.message);
      return;
    }
    await refreshProfile();
  };

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40 }}>
        <FoldSection
          icon="🔑"
          title="Code & logo"
          hint={`Your code ${trainer.join_code} and your logo`}
          open={tab === "code"}
          onToggle={() => toggleTab("code")}
        >
          <>
            <Pressable
              style={styles.logoBlock}
              onPress={pickLogo}
              disabled={uploadingLogo}
            >
              {logoPreview ? (
                <ClientAvatar name={displayName} url={logoPreview} size={96} />
              ) : (
                <TrainerLogo
                  name={displayName}
                  path={trainer.logo_path}
                  size={96}
                />
              )}
              {uploadingLogo ? (
                <ActivityIndicator
                  color={themeText("#22C55E")}
                  style={{ marginTop: 8 }}
                />
              ) : (
                <Text style={styles.link}>
                  {trainer.logo_path || logoPreview
                    ? "Change logo"
                    : "Add your logo"}
                </Text>
              )}
              <Text style={styles.hint}>
                Your clients see this in their app.
              </Text>
            </Pressable>

            <View style={styles.codeBox}>
              <Text style={styles.label}>Your trainer code</Text>
              <Text style={styles.code}>{trainer.join_code}</Text>
              <Text style={[styles.hint, { textAlign: "center" }]}>
                {trainer.is_owner
                  ? "Clients sign up with this code."
                  : "Clients and trainers sign up with this code."}
              </Text>
              <View style={styles.codeButtons}>
                <CopyCodeButton code={trainer.join_code} />
                <Pressable
                  style={[styles.secondaryButton, styles.codeButton]}
                  onPress={shareCode}
                >
                  <Text style={styles.secondaryButtonText}>Share my code</Text>
                </Pressable>
              </View>
            </View>
          </>
        </FoldSection>
        <FoldSection
          icon="🏋️"
          title="My training"
          hint="Log your own workouts"
          open={tab === "train"}
          onToggle={() => toggleTab("train")}
        >
          <MyTraining />
        </FoldSection>
        <FoldSection
          icon="💰"
          title="Income"
          hint="Client prices and your monthly total"
          open={tab === "income"}
          onToggle={() => toggleTab("income")}
        >
          <TrainerIncome />
        </FoldSection>
        {trainer.is_owner ? (
          <FoldSection
            icon="🏆"
            title="Challenges"
            hint="Add challenges and share them with all trainers"
            open={tab === "challenges"}
            onToggle={() => toggleTab("challenges")}
          >
            <OwnerChallenges />
          </FoldSection>
        ) : (
          <FoldSection
            icon="🎁"
            title="Plan & refer"
            hint="Your plan and referrals"
            open={tab === "refer"}
            onToggle={() => toggleTab("refer")}
          >
            <>
              <TrainerPlanCard trainer={trainer} />
              {trainer.is_owner ? null : <CancelSubscription />}
              {trial ? (
                <View
                  style={[
                    styles.trialBox,
                    trialLeft !== null &&
                      trialLeft < 0 && { borderColor: themeBorder("#F59E0B") },
                  ]}
                >
                  <Text style={styles.trialTitle}>{trial}</Text>
                  <Text style={styles.hint}>
                    {trialLeft !== null && trialLeft < 0
                      ? "Your access stays on while we sort out your plan."
                      : "Try everything free. We'll remind you before it ends."}
                  </Text>
                </View>
              ) : null}

              <View style={styles.codeBox}>
                <Text style={styles.label}>
                  Your referral code (the same as your trainer code)
                </Text>
                <Text style={styles.code}>{trainer.join_code}</Text>
                <Text style={[styles.hint, { textAlign: "center" }]}>
                  Another trainer enters this when they sign up. For each one
                  who's still with Daily Evolution {REFERRAL_WAIT_MONTHS} months
                  after their free trial, you get {REFERRAL_DISCOUNT_PERCENT}%
                  off a month. {REFERRALS_PER_FREE_MONTH} referrals = a free
                  month. {referralCreditUseLine(!!trainer.free_use_from)} If you
                  cancel, unused referrals become free extra months (no cash
                  refunds).
                </Text>
                <View style={styles.codeButtons}>
                  <CopyCodeButton code={trainer.join_code} />
                  <Pressable
                    style={[styles.secondaryButton, styles.codeButton]}
                    onPress={shareReferral}
                  >
                    <Text style={styles.secondaryButtonText}>
                      Share with a trainer
                    </Text>
                  </Pressable>
                </View>
              </View>

              <View style={styles.rewardRow}>
                <View style={styles.rewardStat}>
                  <Text style={styles.rewardNumber}>{rewards.earned}</Text>
                  <Text style={styles.hint}>earned</Text>
                </View>
                <View style={styles.rewardStat}>
                  <Text style={styles.rewardNumber}>{rewards.unused}</Text>
                  <Text style={styles.hint}>banked</Text>
                </View>
                <View style={styles.rewardStat}>
                  <Text style={styles.rewardNumber}>
                    {prices
                      ? money(
                          referralCreditValue(
                            prices,
                            trainerCurrency(trainer),
                            rewards.unused,
                          ),
                          trainerCurrency(trainer),
                        )
                      : `${rewards.unusedPercent}%`}
                  </Text>
                  <Text style={styles.hint}>off to use</Text>
                </View>
              </View>
              {referrals.length > 0 ? (
                <Text style={styles.sectionHeading}>Trainers you referred</Text>
              ) : null}
              {referrals.map((r, i) => (
                <View key={`${r.name}-${i}`} style={styles.referralRow}>
                  <Text style={styles.readOnly}>{r.name}</Text>
                  <Text
                    style={[
                      styles.hint,
                      { color: themeText(r.counted ? "#22C55E" : "#F59E0B") },
                    ]}
                  >
                    {referralStatusLabel(r)}
                  </Text>
                </View>
              ))}
            </>
          </FoldSection>
        )}
        <Text style={styles.settingsHeading}>Settings</Text>
        <>
          <FoldSection
            icon="👤"
            title="Your details"
            hint="Business name, phone and reminders"
            open={openSetting === "details"}
            onToggle={() => toggleSetting("details")}
          >
            <Text style={styles.label}>Name</Text>
            <Text style={styles.readOnly}>{trainer.name}</Text>
            <Text style={styles.label}>Business name</Text>
            <TextInput
              style={styles.input}
              placeholder="Optional"
              placeholderTextColor="#64748B"
              value={businessName}
              onChangeText={setBusinessName}
            />
            <Text style={styles.label}>Phone</Text>
            <TextInput
              style={styles.input}
              keyboardType="phone-pad"
              value={phone}
              onChangeText={setPhone}
            />

            <Pressable style={styles.button} onPress={save} disabled={saving}>
              {saving ? (
                <ActivityIndicator color={themeText("#0F172A")} />
              ) : (
                <Text style={styles.buttonText}>Save</Text>
              )}
            </Pressable>

            <Text style={styles.sectionHeading}>Notifications</Text>
            <View style={styles.switchRow}>
              <View style={{ flex: 1, marginRight: 12 }}>
                <Text style={styles.switchTitle}>Planning reminders</Text>
                <Text style={styles.hint}>
                  A reminder 2 days before a client's planned workouts run out.
                </Text>
              </View>
              <Switch
                value={trainer.planning_reminders !== false}
                onValueChange={togglePlanningReminders}
                trackColor={{
                  true: themeBg(BRAND_GOLD),
                  false: themeBg("#334155"),
                }}
                accessibilityLabel="Planning reminders"
              />
            </View>
          </FoldSection>
          <FoldSection
            icon="💳"
            title="How your clients pay you"
            hint="Banking details and proof-of-payment WhatsApp"
            open={openSetting === "payments"}
            onToggle={() => toggleSetting("payments")}
          >
            <Text style={styles.hint}>
              Shown to a client right after they sign up with your code.
            </Text>
            {EFT_FIELDS.map(({ key, label }) => (
              <View key={key}>
                <Text style={styles.label}>{label}</Text>
                <TextInput
                  style={styles.input}
                  keyboardType={
                    key === "branch_code" || key === "account_number"
                      ? "number-pad"
                      : "default"
                  }
                  value={eft[key] ?? ""}
                  onChangeText={(value) =>
                    setEft((prev) => ({ ...prev, [key]: value }))
                  }
                />
              </View>
            ))}
            <Text style={styles.label}>
              WhatsApp number for proof of payment
            </Text>
            <TextInput
              style={styles.input}
              keyboardType="phone-pad"
              value={popWhatsapp}
              onChangeText={setPopWhatsapp}
            />
            <Text style={styles.label}>
              International clients: how they pay you
            </Text>
            <TextInput
              style={[
                styles.input,
                { minHeight: 70, textAlignVertical: "top" },
              ]}
              multiline
              placeholder="e.g. PayPal: you@email.com, or your Wise link"
              placeholderTextColor="#64748B"
              value={intlPay}
              onChangeText={setIntlPay}
            />
            <Text style={styles.hint}>
              Shown instead of your EFT details to clients on your International
              prices.
            </Text>

            <Pressable style={styles.button} onPress={save} disabled={saving}>
              {saving ? (
                <ActivityIndicator color={themeText("#0F172A")} />
              ) : (
                <Text style={styles.buttonText}>Save</Text>
              )}
            </Pressable>
          </FoldSection>
          <FoldSection
            icon="📏"
            title="Metric or Imperial"
            hint={
              trainer.units === "imperial"
                ? "Imperial: lb and inches"
                : "Metric: kg and cm"
            }
            open={openSetting === "units"}
            onToggle={() => toggleSetting("units")}
          >
            <Text style={styles.hint}>{UNITS_HINT}</Text>
            <UnitsPicker
              value={trainer.units === "imperial" ? "imperial" : "metric"}
              onChange={saveUnits}
            />
          </FoldSection>
          <FoldSection
            icon="🔒"
            title="App lock"
            hint={appLockSummary(appLock.enabled, appLock.biometrics)}
            open={openSetting === "lock"}
            onToggle={() => toggleSetting("lock")}
          >
            <AppLockSettings showTitle={false} />
          </FoldSection>
          <FoldSection
            icon="🌗"
            title="Light or dark"
            hint="Dark, Light or Match phone"
            open={openSetting === "theme"}
            onToggle={() => toggleSetting("theme")}
          >
            <ThemePicker showTitle={false} />
          </FoldSection>
          <FoldSection
            icon="⚙️"
            title="Account"
            hint={trainer.email}
            open={openSetting === "account"}
            onToggle={() => toggleSetting("account")}
          >
            <Text style={styles.label}>Signed in as</Text>
            <Text style={styles.readOnly}>{trainer.email}</Text>
            <ChangePasswordButton />
            <Pressable style={styles.logout} onPress={signOut}>
              <Text style={styles.logoutText}>Log out</Text>
            </Pressable>
            {trainer.is_owner ? null : <DeleteAccountButton />}
            <AppUpdateLine />
          </FoldSection>
        </>
      </ScrollView>
    </View>
  );
}

const styles = themedStyles({
  container: { flex: 1, backgroundColor: "#0F172A" },
  logoBlock: { alignItems: "center", marginBottom: 20 },
  link: { color: "#D4AF37", fontWeight: "600", marginTop: 8 },
  hint: { color: "#64748B", fontSize: 12, marginTop: 4, marginBottom: 8 },
  codeBox: {
    backgroundColor: "#1E293B",
    borderRadius: 12,
    padding: 16,
    alignItems: "center",
    marginBottom: 8,
  },
  code: {
    color: "#fff",
    fontSize: 32,
    fontWeight: "800",
    letterSpacing: 4,
    marginVertical: 4,
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#1E293B",
    borderRadius: 10,
    padding: 12,
  },
  switchTitle: { color: "#fff", fontWeight: "700", fontSize: 15 },
  sectionHeading: {
    color: "#fff",
    fontSize: 17,
    fontWeight: "700",
    marginTop: 20,
    marginBottom: 6,
  },
  label: { color: "#94A3B8", fontWeight: "600", marginBottom: 6, marginTop: 6 },
  readOnly: { color: "#E2E8F0", fontSize: 15, marginBottom: 6 },
  input: {
    backgroundColor: "#1E293B",
    color: "#fff",
    borderRadius: 10,
    padding: 12,
    marginBottom: 6,
  },
  button: {
    backgroundColor: "#D4AF37",
    borderRadius: 10,
    padding: 14,
    alignItems: "center",
    marginTop: 20,
  },
  buttonText: { color: "#0F172A", fontWeight: "700", fontSize: 16 },
  secondaryButton: {
    borderColor: "#D4AF37",
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 20,
    marginTop: 8,
  },
  secondaryButtonText: { color: "#D4AF37", fontWeight: "700" },
  codeButtons: {
    flexDirection: "row",
    gap: 10,
    flexWrap: "wrap",
    justifyContent: "center",
  },
  codeButton: { paddingHorizontal: 16 },
  trialBox: {
    backgroundColor: "#1E293B",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#22C55E",
    padding: 14,
    marginBottom: 14,
  },
  trialTitle: { color: "#fff", fontSize: 17, fontWeight: "800" },
  rewardRow: { flexDirection: "row", gap: 10, marginTop: 6 },
  rewardStat: {
    flex: 1,
    backgroundColor: "#1E293B",
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
  },
  rewardNumber: { color: "#fff", fontSize: 22, fontWeight: "800" },
  referralRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: "#1E293B",
    borderRadius: 10,
    padding: 12,
    marginBottom: 8,
  },
  logout: { alignItems: "center", marginTop: 24 },
  logoutText: { color: "#64748B", fontSize: 14, fontWeight: "600" },
  settingsHeading: {
    color: "#94A3B8",
    fontSize: 13,
    fontWeight: "700",
    marginTop: 22,
    marginBottom: 2,
    textTransform: "uppercase",
    letterSpacing: 1,
  },
});
