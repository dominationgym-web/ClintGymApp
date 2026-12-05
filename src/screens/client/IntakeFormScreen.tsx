import React, { useEffect, useRef, useState } from "react";
import { View, Text, ActivityIndicator, Alert } from "react-native";
import Pressable from "@/components/Pressable";
import { ScrollView } from "@/components/ScrollView";
import TextInput from "@/components/TextInput";
import TimeInput from "@/components/TimeInput";
import { SafeAreaView } from "react-native-safe-area-context";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";
import { INTAKE_ACTIVITY_LEVELS } from "@/lib/dietPlan";
import { MAIN_LIFTS, NO_LIFTS, suggestLevel, TRAINING_YEARS } from "@/lib/foundation";
import InjuryList from "@/components/InjuryList";
import { firstIntakeProblem, INTAKE_DAYS, INTAKE_PAGES, intakePageProblem, type IntakeRequired } from "@/lib/intakePages";
import { themeText, themedStyles } from "@/lib/theme";
import { useStepBack } from "@/hooks/useStepBack";

function YesNo({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean | null;
  onChange: (v: boolean) => void;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.row}>
        <Pressable style={[styles.pill, value === true && styles.pillSelected]} onPress={() => onChange(true)}>
          <Text style={[styles.pillText, value === true && styles.pillTextSelected]}>Yes</Text>
        </Pressable>
        <Pressable style={[styles.pill, value === false && styles.pillSelected]} onPress={() => onChange(false)}>
          <Text style={[styles.pillText, value === false && styles.pillTextSelected]}>No</Text>
        </Pressable>
      </View>
    </View>
  );
}

function TimeField({ label, value, onChangeText }: { label: string; value: string; onChangeText: (v: string) => void }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TimeInput
        style={styles.timeInput}
        value={value}
        onChangeText={onChangeText}
        placeholder="HH:MM"
        placeholderTextColor="#64748B"
      />
    </View>
  );
}

function ChoiceField({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: string[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.choiceWrap}>
        {options.map((opt) => (
          <Pressable
            key={opt}
            style={[styles.pill, value === opt && styles.pillSelected]}
            onPress={() => onChange(opt)}
          >
            <Text style={[styles.pillText, value === opt && styles.pillTextSelected]}>{opt}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function MultiChoiceField({
  label,
  options,
  values,
  onToggle,
}: {
  label: string;
  options: string[];
  values: string[];
  onToggle: (opt: string) => void;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.choiceWrap}>
        {options.map((opt) => (
          <Pressable
            key={opt}
            style={[styles.pill, values.includes(opt) && styles.pillSelected]}
            onPress={() => onToggle(opt)}
          >
            <Text style={[styles.pillText, values.includes(opt) && styles.pillTextSelected]}>{opt}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const GOAL_OPTIONS = [
  "Gain muscle",
  "Get stronger",
  "Lose fat",
  "General health and wellbeing",
  "Improve mental fortitude",
  "Training for something specific",
];

const OCCUPATION_TYPES = ["Desk / office", "Physical / labour", "Healthcare", "Education", "Self-employed", "Other"];
const TRAINING_DURATIONS = ["Under 30 min", "30-45 min", "45-60 min", "Over 60 min"];
const CAFFEINE_AMOUNTS = ["None", "1 cup", "2-3 cups", "4+ cups"];

export default function IntakeFormScreen() {
  const { client, refreshProfile } = useAuth();
  const [saving, setSaving] = useState(false);
  // One page per section, like the check-in (app-flow review C6, 2026-10-18).
  const [page, setPage] = useState(0);
  // Phone Back closes what is open first, one step at a time.
  useStepBack(page > 0, () => setPage((p) => Math.max(0, p - 1)));
  const scrollRef = useRef<ScrollView>(null);
  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [page]);

  const [age, setAge] = useState("");
  const [sex, setSex] = useState("");
  // For the trainer's diet planner (0071): fills in the client's BMR.
  const [heightCm, setHeightCm] = useState("");
  const [weightKg, setWeightKg] = useState("");
  const [activity, setActivity] = useState("");

  const [goals, setGoals] = useState<string[]>([]);
  // Training experience as two facts, not a label (GRIZZ, 2026-12-05): the
  // app suggests a level from them and the trainer decides.
  const [trainingYears, setTrainingYears] = useState("");
  const [mainLifts, setMainLifts] = useState<string[]>([]);
  // "None of these" can't sit with a lift.
  const toggleLift = (opt: string) =>
    setMainLifts((prev) =>
      prev.includes(opt) ? prev.filter((l) => l !== opt) : opt === NO_LIFTS ? [NO_LIFTS] : [...prev.filter((l) => l !== NO_LIFTS), opt],
    );
  const [trainingForDetail, setTrainingForDetail] = useState("");
  const toggleGoal = (opt: string) =>
    setGoals((prev) => (prev.includes(opt) ? prev.filter((g) => g !== opt) : [...prev, opt]));

  const [occupationType, setOccupationType] = useState("");
  const [occupationOther, setOccupationOther] = useState("");
  const [jobStress, setJobStress] = useState("");
  const [workSetting, setWorkSetting] = useState("");
  const [workStart, setWorkStart] = useState("");
  const [workFinish, setWorkFinish] = useState("");
  const [homeArrival, setHomeArrival] = useState("");

  const [eatsBreakfast, setEatsBreakfast] = useState<boolean | null>(null);
  const [firstMealTime, setFirstMealTime] = useState("");
  const [dinnerTime, setDinnerTime] = useState("");
  const [properLunchBreak, setProperLunchBreak] = useState<boolean | null>(null);
  const [eatsDuringLunch, setEatsDuringLunch] = useState<boolean | null>(null);

  const [wakeTime, setWakeTime] = useState("");
  const [bedtime, setBedtime] = useState("");
  const [hasCaregiving, setHasCaregiving] = useState<boolean | null>(null);

  const [currentlyTraining, setCurrentlyTraining] = useState<boolean | null>(null);
  const [trainingTime, setTrainingTime] = useState("");
  const [trainingDuration, setTrainingDuration] = useState("");
  const [trainsAfterWork, setTrainsAfterWork] = useState<boolean | null>(null);
  // Days they train or would like to (GRIZZ, 2026-10-30): the trainer sees them
  // in the intake answers and when picking a program's days.
  const [trainingDays, setTrainingDays] = useState<string[]>([]);
  const toggleDay = (day: string) =>
    setTrainingDays((prev) => (prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]));

  const [hasHealthCondition, setHasHealthCondition] = useState<boolean | null>(null);
  const [healthDetail, setHealthDetail] = useState("");
  // Injuries go straight into the client's injury list (client_injuries), the
  // same one Profile and the trainer's injury check use.
  const [hasInjury, setHasInjury] = useState<boolean | null>(null);
  const [smoker, setSmoker] = useState<boolean | null>(null);
  const [stressed, setStressed] = useState<boolean | null>(null);
  const [caffeineAmount, setCaffeineAmount] = useState("");
  const [lastCaffeineTime, setLastCaffeineTime] = useState("");

  if (!client) return null;

  const yn = (v: boolean | null) => (v === null ? "Not answered" : v ? "Yes" : "No");

  const required: IntakeRequired = {
    sex,
    age,
    heightCm,
    weightKg,
    activity,
    goals,
    trainingYears,
    mainLifts,
    occupationType,
    eatsBreakfast,
    currentlyTraining,
    trainingDays,
    hasInjury,
  };

  // An injury answered Yes needs at least one injury on the list.
  const injuriesListed = async () => {
    if (!hasInjury) return true;
    const { count } = await supabase
      .from("client_injuries")
      .select("id", { count: "exact", head: true })
      .eq("client_id", client.id)
      .is("healed_on", null);
    if (count) return true;
    Alert.alert("Your injury", "Tap Add an injury and pick where it is, or change your answer to No.");
    return false;
  };

  const next = () => {
    const problem = intakePageProblem(page, required);
    if (problem) {
      Alert.alert(problem.title, problem.message);
      return;
    }
    setPage(page + 1);
  };

  const handleSubmit = async () => {
    const gap = firstIntakeProblem(required);
    if (gap) {
      setPage(gap.page);
      Alert.alert(gap.problem.title, gap.problem.message);
      return;
    }
    if (!(await injuriesListed())) return;
    const height = Number(heightCm.replace(",", "."));
    const weight = Number(weightKg.replace(",", "."));

    const responses: Record<string, string> = {
      age: age.trim(),
      sex,
      height_cm: String(height),
      weight_kg: String(weight),
      activity_level: activity,
      training_goals: goals.join(", "),
      training_years: trainingYears,
      ...(trainingYears === "Never" ? {} : { main_lifts: mainLifts.join(", ") }),
      occupation_type: occupationType === "Other" ? occupationOther.trim() || "Other" : occupationType,
      job_stress_level: jobStress || "Not answered",
      work_setting: workSetting || "Not answered",
      work_start_time: workStart.trim() || "Not answered",
      work_finish_time: workFinish.trim() || "Not answered",
      home_arrival_time: homeArrival.trim() || "Not answered",
      eats_breakfast: yn(eatsBreakfast),
      dinner_time: dinnerTime.trim() || "Not answered",
      proper_lunch_break: yn(properLunchBreak),
      eats_during_lunch: yn(eatsDuringLunch),
      wake_time: wakeTime.trim() || "Not answered",
      bedtime: bedtime.trim() || "Not answered",
      has_caregiving_responsibilities: yn(hasCaregiving),
      currently_training: yn(currentlyTraining),
      training_days: INTAKE_DAYS.filter((d) => trainingDays.includes(d)).join(", "),
      smoker_or_vaper: yn(smoker),
      caffeine_amount: caffeineAmount || "Not answered",
      last_caffeine_time: lastCaffeineTime.trim() || "Not answered",
      has_health_condition_or_medication: yn(hasHealthCondition),
      high_stress_or_anxiety: yn(stressed),
      injuries_or_pain: yn(hasInjury),
    };

    if (!eatsBreakfast) {
      responses.first_meal_time = firstMealTime.trim() || "Not answered";
    }
    if (currentlyTraining) {
      responses.training_time_of_day = trainingTime.trim() || "Not answered";
      responses.training_duration = trainingDuration || "Not answered";
      responses.trains_after_work = yn(trainsAfterWork);
    }
    if (hasHealthCondition) {
      responses.health_condition_detail = healthDetail.trim() || "Not specified";
    }
    if (goals.includes("Training for something specific")) {
      responses.training_for_event = trainingForDetail.trim() || "Not specified";
    }

    setSaving(true);
    const { error } = await supabase.from("clients").update({
        intake_responses: responses,
        // Shown as their goals on Profile and the trainer's Overview; the trainer can change them.
        goals: responses.training_for_event ? `${responses.training_goals} (${responses.training_for_event})` : responses.training_goals,
        sex: sex === "Male" ? "male" : "female",
        // The app's suggestion until the trainer picks a level.
        training_level: suggestLevel(responses)?.level ?? null,
      }).eq("id", client.id);
    setSaving(false);
    if (error) {
      Alert.alert("Couldn't save", error.message);
      return;
    }
    await refreshProfile();
  };

  return (
    // Shown outside the app's navigator, so it keeps clear of the phone's clock
    // itself. iOS's own top inset is off: it left a big gap above the title,
    // and the form still slid under the clock when scrolled (GRIZZ, 2026-10-21).
    <SafeAreaView style={styles.container} edges={["top"]}>
    <ScrollView
      ref={scrollRef}
      style={styles.container}
      contentContainerStyle={{ padding: 20 }}
      contentInsetAdjustmentBehavior="never"
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.title}>Before we get started</Text>
      {page === 0 && <Text style={styles.intro}>Quick taps, no essays. Two minutes and your trainer knows your routine.</Text>}
      <View style={styles.dots}>
        {INTAKE_PAGES.map((label, i) => (
          <View key={label} style={[styles.dot, i <= page && styles.dotOn]} />
        ))}
      </View>
      <Text style={styles.pageCount}>
        {page + 1} of {INTAKE_PAGES.length}
      </Text>

      {page === 0 && (
      <>
      <Text style={styles.sectionHeading}>About you</Text>
      <ChoiceField label="Are you male or female?" options={["Male", "Female"]} value={sex} onChange={setSex} />
      <View style={styles.field}>
        <Text style={styles.label}>Age</Text>
        <TextInput
          style={styles.timeInput}
          value={age}
          onChangeText={setAge}
          placeholder="e.g. 34"
          placeholderTextColor="#64748B"
          keyboardType="number-pad"
        />
      </View>

      <View style={styles.field}>
        <Text style={styles.label}>Height (cm)</Text>
        <TextInput
          style={styles.timeInput}
          value={heightCm}
          onChangeText={setHeightCm}
          placeholder="e.g. 175"
          placeholderTextColor="#64748B"
          keyboardType="decimal-pad"
          maxLength={5}
        />
      </View>
      <View style={styles.field}>
        <Text style={styles.label}>Weight (kg)</Text>
        <TextInput
          style={styles.timeInput}
          value={weightKg}
          onChangeText={setWeightKg}
          placeholder="e.g. 82"
          placeholderTextColor="#64748B"
          keyboardType="decimal-pad"
          maxLength={5}
        />
      </View>
      <ChoiceField
        label="How active are you?"
        options={INTAKE_ACTIVITY_LEVELS.map((a) => a.label)}
        value={activity}
        onChange={setActivity}
      />
      {activity ? (
        <Text style={styles.activityHint}>{INTAKE_ACTIVITY_LEVELS.find((a) => a.label === activity)?.detail}</Text>
      ) : null}

      </>
      )}
      {page === 1 && (
      <>
      <Text style={styles.sectionHeading}>Your goals</Text>
      <MultiChoiceField
        label="What are you wanting to achieve from your training? (pick all that apply)"
        options={GOAL_OPTIONS}
        values={goals}
        onToggle={toggleGoal}
      />
      {goals.includes("Training for something specific") && (
        <View style={styles.field}>
          <TextInput
            style={styles.textInput}
            value={trainingForDetail}
            onChangeText={setTrainingForDetail}
            placeholder="What are you training for?"
            placeholderTextColor="#64748B"
          />
        </View>
      )}

      <ChoiceField
        label="How long have you been training regularly?"
        options={[...TRAINING_YEARS]}
        value={trainingYears}
        onChange={setTrainingYears}
      />
      {trainingYears && trainingYears !== "Never" ? (
        <MultiChoiceField
          label="Which of these can you do with good form? (pick all that apply)"
          options={[...MAIN_LIFTS, NO_LIFTS]}
          values={mainLifts}
          onToggle={toggleLift}
        />
      ) : null}

      </>
      )}
      {page === 2 && (
      <>
      <Text style={styles.sectionHeading}>Work</Text>
      <ChoiceField label="What kind of work do you do?" options={OCCUPATION_TYPES} value={occupationType} onChange={setOccupationType} />
      {occupationType === "Other" && (
        <View style={styles.field}>
          <TextInput
            style={styles.textInput}
            value={occupationOther}
            onChangeText={setOccupationOther}
            placeholder="What do you do?"
            placeholderTextColor="#64748B"
          />
        </View>
      )}
      <ChoiceField label="How stressful is it?" options={["Low", "Moderate", "High"]} value={jobStress} onChange={setJobStress} />
      <ChoiceField label="Where do you mostly work?" options={["Office", "Home", "Shift work", "Other"]} value={workSetting} onChange={setWorkSetting} />
      <TimeField label="Start time" value={workStart} onChangeText={setWorkStart} />
      <TimeField label="Finish time" value={workFinish} onChangeText={setWorkFinish} />
      <TimeField label="Time you usually get home" value={homeArrival} onChangeText={setHomeArrival} />

      </>
      )}
      {page === 3 && (
      <>
      <Text style={styles.sectionHeading}>Meals</Text>
      <YesNo label="Do you eat breakfast?" value={eatsBreakfast} onChange={setEatsBreakfast} />
      {eatsBreakfast === false && <TimeField label="Time of your first meal" value={firstMealTime} onChangeText={setFirstMealTime} />}
      <TimeField label="Usual dinner time" value={dinnerTime} onChangeText={setDinnerTime} />
      <YesNo label="Do you get a proper lunch break?" value={properLunchBreak} onChange={setProperLunchBreak} />
      <YesNo label="Do you actually eat during it?" value={eatsDuringLunch} onChange={setEatsDuringLunch} />

      </>
      )}
      {page === 4 && (
      <>
      <Text style={styles.sectionHeading}>Daily structure</Text>
      <TimeField label="Wake time" value={wakeTime} onChangeText={setWakeTime} />
      <TimeField label="Bedtime" value={bedtime} onChangeText={setBedtime} />
      <YesNo label="Kids or caregiving that shapes your day?" value={hasCaregiving} onChange={setHasCaregiving} />

      </>
      )}
      {page === 5 && (
      <>
      <Text style={styles.sectionHeading}>Training habits</Text>
      <YesNo label="Are you training at the moment? (gym, home or with another coach)" value={currentlyTraining} onChange={setCurrentlyTraining} />
      {currentlyTraining && (
        <>
          <TimeField label="What time of day?" value={trainingTime} onChangeText={setTrainingTime} />
          <ChoiceField label="Session length" options={TRAINING_DURATIONS} value={trainingDuration} onChange={setTrainingDuration} />
          <YesNo label="Is that after work?" value={trainsAfterWork} onChange={setTrainsAfterWork} />
        </>
      )}
      {currentlyTraining !== null && (
        <MultiChoiceField
          label={currentlyTraining ? "Which days do you train? (pick all that apply)" : "Which days would you like to train? (pick all that apply)"}
          options={[...INTAKE_DAYS]}
          values={trainingDays}
          onToggle={toggleDay}
        />
      )}

      </>
      )}
      {page === 6 && (
      <>
      <Text style={styles.sectionHeading}>Health &amp; lifestyle</Text>
      <YesNo label="Any health conditions or medication we should know about?" value={hasHealthCondition} onChange={setHasHealthCondition} />
      {hasHealthCondition && (
        <View style={styles.field}>
          <TextInput
            style={[styles.textInput, styles.multiline]}
            value={healthDetail}
            onChangeText={setHealthDetail}
            placeholder="Briefly, what should we know?"
            placeholderTextColor="#64748B"
            multiline
          />
        </View>
      )}
      <YesNo label="Do you often feel highly stressed, or suffer with anxiety?" value={stressed} onChange={setStressed} />
      {stressed && (
        <View style={styles.stressNote}>
          <Text style={styles.stressNoteText}>
            {sex === "Female"
              ? "Thanks for telling us. Our 12-week Women's Health Reset was made for this: it starts gently, calms your stress and sleep first, then builds your training up slowly. Your coach will talk to you about starting it."
              : "Thanks for telling us. Our 12-week Men's Health Reset was made for this: it starts gently, calms your stress and sleep first, then builds your training up slowly. Your coach will talk to you about starting it."}
          </Text>
          <Text style={styles.stressNoteSmall}>
            If it's severe or getting worse, please also speak to your doctor. Training helps, but it isn't a replacement for proper care.
          </Text>
        </View>
      )}
      <YesNo label="Do you smoke or vape?" value={smoker} onChange={setSmoker} />
      <ChoiceField label="Caffeine per day" options={CAFFEINE_AMOUNTS} value={caffeineAmount} onChange={setCaffeineAmount} />
      {caffeineAmount && caffeineAmount !== "None" && (
        <TimeField label="Time of your last one" value={lastCaffeineTime} onChangeText={setLastCaffeineTime} />
      )}

      </>
      )}

      {page === 7 && (
      <>
      <Text style={styles.sectionHeading}>Injuries</Text>
      <YesNo label="Any injuries or pain?" value={hasInjury} onChange={setHasInjury} />
      {hasInjury && (
        <View style={styles.field}>
          <Text style={styles.activityHint}>Add each one: where it is and a short note. Your coach plans around them.</Text>
          <InjuryList clientId={client.id} role="client" />
        </View>
      )}
      </>
      )}

      {page < INTAKE_PAGES.length - 1 ? (
        <Pressable style={styles.button} onPress={next}>
          <Text style={styles.buttonText}>Next: {INTAKE_PAGES[page + 1]} ›</Text>
        </Pressable>
      ) : (
        <Pressable style={styles.button} onPress={handleSubmit} disabled={saving}>
          {saving ? <ActivityIndicator color={themeText("#0F172A")} /> : <Text style={styles.buttonText}>Submit</Text>}
        </Pressable>
      )}
      {page > 0 && (
        <Pressable style={styles.backButton} onPress={() => setPage(page - 1)} disabled={saving}>
          <Text style={styles.backText}>‹ Back</Text>
        </Pressable>
      )}
    </ScrollView>
    </SafeAreaView>
  );
}

const styles = themedStyles({
  container: { flex: 1, backgroundColor: "#0F172A" },
  title: { fontSize: 24, fontWeight: "700", color: "#fff", marginBottom: 8 },
  intro: { color: "#94A3B8", fontSize: 13, lineHeight: 19, marginBottom: 8 },
  stressNote: { backgroundColor: "#1E293B", borderRadius: 10, borderLeftWidth: 3, borderLeftColor: "#D4AF37", padding: 12, marginBottom: 14 },
  stressNoteText: { color: "#E2E8F0", fontSize: 13.5, lineHeight: 19 },
  stressNoteSmall: { color: "#94A3B8", fontSize: 12, lineHeight: 17, marginTop: 6 },
  sectionHeading: { color: "#22C55E", fontWeight: "700", fontSize: 15, marginTop: 22, marginBottom: 10 },
  field: { marginBottom: 16 },
  label: { color: "#E2E8F0", fontSize: 14, marginBottom: 8, lineHeight: 19 },
  activityHint: { color: "#94A3B8", fontSize: 12, marginTop: -8, marginBottom: 14 },
  timeInput: { backgroundColor: "#1E293B", color: "#fff", borderRadius: 10, padding: 12, maxWidth: 160 },
  textInput: { backgroundColor: "#1E293B", color: "#fff", borderRadius: 10, padding: 12 },
  multiline: { minHeight: 70, textAlignVertical: "top" },
  row: { flexDirection: "row", gap: 10 },
  choiceWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  pill: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: "#1E293B",
    borderWidth: 1,
    borderColor: "#334155",
  },
  pillSelected: { backgroundColor: "#22C55E", borderColor: "#22C55E" },
  pillText: { color: "#94A3B8", fontSize: 13, fontWeight: "600" },
  pillTextSelected: { color: "#0F172A" },
  button: { backgroundColor: "#D4AF37", borderRadius: 10, padding: 14, alignItems: "center", marginTop: 24, marginBottom: 6 },
  backButton: { padding: 14, alignItems: "center", marginBottom: 40 },
  backText: { color: "#94A3B8", fontWeight: "600", fontSize: 15 },
  dots: { flexDirection: "row", gap: 6, marginTop: 8 },
  dot: { flex: 1, height: 4, borderRadius: 2, backgroundColor: "#334155" },
  dotOn: { backgroundColor: "#22C55E" },
  pageCount: { color: "#64748B", fontSize: 12, marginTop: 6 },
  buttonText: { color: "#0F172A", fontWeight: "700", fontSize: 16 },
});
