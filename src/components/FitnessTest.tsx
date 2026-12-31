import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, AppState, Modal, Text, Vibration, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Pressable from "@/components/Pressable";
import { ScrollView } from "@/components/ScrollView";
import TextInput from "@/components/TextInput";
import KeyboardSafe from "@/components/KeyboardSafe";
import ModalSafeArea from "@/components/ModalSafeArea";
import KeepScreenOn from "@/components/KeepScreenOn";
import MedicalHoldNotice from "@/components/MedicalHoldNotice";
import { supabase } from "@/lib/supabase";
import { toIsoDate } from "@/lib/dates";
import { BRAND_GOLD } from "@/lib/brand";
import { formatClock } from "@/lib/programs";
import { heartRateOk, type CardioTest } from "@/lib/progress";
import { countdownCue } from "@/lib/timerWorkouts";
import { playTimerSound, prepareTimerSounds, setTimerSoundOn } from "@/lib/timerSounds";
import { setFitnessTestEnd } from "@/lib/notifications";
import { connectStrap, connectedStrap, lastStrap, onHeartRateReading, scanForStraps, strapSupported, type FoundStrap, type StrapConnection } from "@/lib/heartRateStrap";
import {
  ANSWER_SECONDS,
  COUNT_IN_SECONDS,
  NO_HR,
  TEST_MACHINES,
  TEST_MINUTES,
  addReading,
  againstBefore,
  averageHr,
  oddDistance,
  readRunning,
  testStage,
  type HrTotal,
  type RunningTest,
} from "@/lib/fitnessTest";
import { themeText, themedStyles } from "@/lib/theme";

const RUNNING_KEY = "fitness-test-running";

/** The test this client has under way on this phone, e.g. after the app was closed. */
export async function runningFitnessTest(clientId: string): Promise<RunningTest | null> {
  return readRunning(await AsyncStorage.getItem(RUNNING_KEY).catch(() => null), clientId, Date.now());
}

const number = (s: string): number => Number(s.trim().replace(",", ".") || NaN);

type Saved = { id: string; value: number; unit: "m" | "cal"; line: string; heart: number | null };

// A fitness test timed by the app (GRIZZ, 2026-12-30): tap the machine, tap 10,
// 15, 20 or 30 minutes, push Start. The clock runs to the end with no pause,
// then asks for the distance within 30 seconds. After that they can still put
// it in, marked as put in late, so nobody loses a 30 minute test. A connected
// heart rate monitor fills in the average by itself.
export default function FitnessTest({
  clientId,
  onSaved,
  onDone,
}: {
  clientId: string;
  /** The saved test's graph (see cardioChoices) and what it measured. */
  onSaved?: (key: string, measure: "distance" | "calories") => void;
  /** The whole test is finished and closed. */
  onDone?: () => void;
}) {
  const [machine, setMachine] = useState<string | null>(null);
  const [other, setOther] = useState("");
  const [minutes, setMinutes] = useState<number | null>(null);
  const [hold, setHold] = useState(false);
  const [starting, setStarting] = useState(false);
  const [test, setTest] = useState<RunningTest | null>(null);
  const strap = useStrap();

  useEffect(() => {
    runningFitnessTest(clientId).then((t) => t && setTest(t));
  }, [clientId]);

  const name = machine === "Other" ? other.trim() : machine;
  const ready = !!name && !!minutes;

  const start = async () => {
    if (!name || !minutes) return;
    setStarting(true);
    // Serious symptoms on a check-in hold every workout (0133), this one too.
    const { data: held } = await supabase.rpc("has_medical_hold", { p_client: clientId });
    await prepareTimerSounds();
    setStarting(false);
    if (held) return setHold(true);
    const t: RunningTest = { clientId, machine: name, seconds: minutes * 60, startsAt: Date.now() + COUNT_IN_SECONDS * 1000 };
    AsyncStorage.setItem(RUNNING_KEY, JSON.stringify(t)).catch(() => undefined);
    setTest(t);
  };

  if (hold) return <MedicalHoldNotice />;

  return (
    <View>
      <Text style={styles.label}>Which test?</Text>
      <View style={styles.chips}>
        {[...TEST_MACHINES, "Other"].map((m) => (
          <Chip key={m} label={m} on={machine === m} onPress={() => setMachine(m)} />
        ))}
      </View>
      {machine === "Other" && (
        <TextInput style={styles.input} value={other} onChangeText={setOther} placeholder="Which machine or exercise?" placeholderTextColor="#64748B" maxLength={60} />
      )}
      <Text style={styles.label}>How long?</Text>
      <View style={styles.chips}>
        {TEST_MINUTES.map((m) => (
          <Chip key={m} label={`${m} min`} on={minutes === m} onPress={() => setMinutes(m)} fill />
        ))}
      </View>
      {strap.supported && <StrapRow strap={strap} />}
      <Text style={styles.note}>
        Warm up first, then set the machine to 0. After Start you get {COUNT_IN_SECONDS} seconds to get ready. The clock can't be paused. Stop straight away if you feel chest pain, dizzy or faint.
      </Text>
      <Pressable style={[styles.button, (!ready || starting) && { opacity: 0.4 }]} onPress={start} disabled={!ready || starting} accessibilityRole="button">
        {starting ? <ActivityIndicator color={themeText("#0B1426")} /> : <Text style={styles.buttonText}>▶ Start</Text>}
      </Pressable>
      {test && (
        <RunModal
          test={test}
          bpm={strap.bpm}
          onSaved={onSaved}
          onClose={(finished) => {
            AsyncStorage.removeItem(RUNNING_KEY).catch(() => undefined);
            setFitnessTestEnd(null);
            setTest(null);
            if (finished) {
              setMachine(null);
              setMinutes(null);
              onDone?.();
            }
          }}
        />
      )}
    </View>
  );
}

function RunModal({
  test,
  bpm,
  onSaved,
  onClose,
}: {
  test: RunningTest;
  bpm: number | null;
  onSaved?: (key: string, measure: "distance" | "calories") => void;
  onClose: (finished: boolean) => void;
}) {
  const [now, setNow] = useState(Date.now());
  const [sound, setSound] = useState(true);
  const [unit, setUnit] = useState<"m" | "cal">("m");
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [heart, setHeart] = useState("");
  const [calories, setCalories] = useState("");
  const hr = useRef<HrTotal>(NO_HR);
  const lastCue = useRef("");
  // When they first tapped Save: a retry or a "check this" doesn't make it late.
  const answeredAt = useRef<number | null>(null);

  const endsAt = test.startsAt + test.seconds * 1000;
  const at = testStage(test, now);

  useEffect(() => {
    prepareTimerSounds().then(setSound);
    return onHeartRateReading((b) => {
      const t = Date.now();
      if (t >= test.startsAt && t <= endsAt) hr.current = addReading(hr.current, b, t);
    });
  }, [test, endsAt]);

  useEffect(() => {
    if (saved) return;
    const id = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(id);
  }, [saved]);

  // Left the app mid-test: the phone still says when time is up.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "background") setFitnessTestEnd(endsAt, test.machine);
      else if (s === "active") {
        setNow(Date.now());
        setFitnessTestEnd(null);
      }
    });
    return () => sub.remove();
  }, [endsAt, test.machine]);

  // Sounds and buzzes: a count in, 30 seconds to go, the last 10, then the end.
  useEffect(() => {
    if (saved) return;
    const key = `${at.stage}-${at.left}`;
    if (lastCue.current === key) return;
    const before = lastCue.current.split("-").slice(0, -1).join("-");
    lastCue.current = key;
    if (at.stage === "running" && before === "count-in") {
      Vibration.vibrate([0, 600]);
      playTimerSound("go");
    } else if (at.stage === "answer" && before === "running") {
      Vibration.vibrate([0, 500, 200, 500, 200, 500]);
      playTimerSound("finish");
    } else if (at.stage !== "answer") {
      const cue = countdownCue(at.left, at.stage === "running" ? test.seconds : COUNT_IN_SECONDS + 1);
      if (!cue) return;
      if (cue !== "ticker") Vibration.vibrate(80);
      playTimerSound(cue);
    }
  }, [at.stage, at.left, saved, test.seconds]);

  const stop = () =>
    Alert.alert("Stop the test?", "It only counts if you go the full time, so it won't be saved.", [
      { text: "Keep going", style: "cancel" },
      { text: "Stop", style: "destructive", onPress: () => onClose(false) },
    ]);
  const leave = () =>
    Alert.alert("Leave without saving?", "This test will be lost.", [
      { text: "Go back", style: "cancel" },
      { text: "Leave", style: "destructive", onPress: () => onClose(false) },
    ]);

  const save = () => {
    const v = number(value);
    if (!(v > 0) || v > (unit === "m" ? 200000 : 10000)) return Alert.alert("Check this", unit === "m" ? "Type the distance in metres, for example 7006." : "Type the calories, for example 250.");
    answeredAt.current ??= Date.now();
    const odd = unit === "m" ? oddDistance(v, test.seconds) : null;
    if (odd)
      return Alert.alert("Is this distance right?", odd, [
        { text: "Change it", style: "cancel" },
        { text: "Yes, save it", onPress: () => store(v) },
      ]);
    store(v);
  };

  const store = async (v: number) => {
    setSaving(true);
    const average = averageHr(hr.current, test.seconds);
    const { data, error } = await supabase
      .from("client_cardio_tests")
      .insert({
        client_id: test.clientId,
        test_date: toIsoDate(new Date(test.startsAt)),
        machine: test.machine,
        seconds: test.seconds,
        distance_m: unit === "m" ? v : null,
        calories: unit === "cal" ? v : null,
        avg_heart_rate: average != null && heartRateOk(average) ? average : null,
        timed_live: true,
        put_in_late: (answeredAt.current ?? Date.now()) > endsAt + ANSWER_SECONDS * 1000,
      })
      .select("id")
      .single();
    if (error || !data) {
      setSaving(false);
      return Alert.alert("Couldn't save it", `${error?.message ?? "Please try again."}\n\nYour number is still here. Check your internet and tap Save again.`);
    }
    // Saved: an app that closes now mustn't ask for it a second time.
    AsyncStorage.removeItem(RUNNING_KEY).catch(() => undefined);
    const { data: before } = await supabase
      .from("client_cardio_tests")
      .select("id, test_date, distance_m, calories")
      .eq("client_id", test.clientId)
      .eq("machine", test.machine)
      .eq("seconds", test.seconds)
      .neq("id", data.id)
      .order("test_date", { ascending: false })
      .limit(200);
    setSaving(false);
    setSaved({ id: data.id, value: v, unit, line: before ? againstBefore(v, unit, before as CardioTest[]) : "", heart: average });
    onSaved?.(`${test.machine.trim().toLowerCase()}|${test.seconds}`, unit === "m" ? "distance" : "calories");
  };

  // The extras: no rush, the test is already saved.
  const finish = async () => {
    if (!saved) return;
    const extra: { avg_heart_rate?: number; calories?: number } = {};
    if (heart.trim()) {
      const h = Math.round(number(heart));
      if (!heartRateOk(h)) return Alert.alert("Check this", "The average heart rate must be a number between 30 and 240.");
      extra.avg_heart_rate = h;
    }
    if (calories.trim()) {
      const c = number(calories);
      if (!(c > 0) || c > 10000) return Alert.alert("Check this", "Calories must be a number, for example 250.");
      extra.calories = c;
    }
    if (Object.keys(extra).length) {
      setSaving(true);
      const { data, error } = await supabase.from("client_cardio_tests").update(extra).eq("id", saved.id).select("id");
      setSaving(false);
      if (error || !data?.length) return Alert.alert("Couldn't save it", error?.message ?? "Please try again.");
      onSaved?.(`${test.machine.trim().toLowerCase()}|${test.seconds}`, saved.unit === "m" ? "distance" : "calories");
    }
    onClose(true);
  };

  const title = `${test.machine} · ${Math.round(test.seconds / 60)} min`;
  const back = saved ? () => onClose(true) : at.stage === "answer" ? leave : stop;

  return (
    <Modal visible animationType="slide" onRequestClose={back}>
      <KeyboardSafe>
        <ModalSafeArea style={styles.screen}>
          {!saved && <KeepScreenOn />}
          {saved ? (
            <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
              <Text style={styles.kicker}>{title}</Text>
              <Text style={styles.big}>
                {saved.value} {saved.unit}
              </Text>
              <Text style={styles.line}>Saved ✓ {saved.line}</Text>
              {saved.heart != null ? (
                <Text style={styles.line}>❤️ Average heart rate {saved.heart}</Text>
              ) : (
                <>
                  <Text style={styles.label}>Average heart rate (if you have it)</Text>
                  <TextInput style={styles.input} value={heart} onChangeText={setHeart} placeholder="e.g. 145" placeholderTextColor="#64748B" keyboardType="number-pad" />
                </>
              )}
              <Text style={styles.note}>The same distance with a lower heart rate means you're getting fitter.</Text>
              {saved.unit === "m" && (
                <>
                  <Text style={styles.label}>Calories (if the machine shows them)</Text>
                  <TextInput style={styles.input} value={calories} onChangeText={setCalories} placeholder="e.g. 250" placeholderTextColor="#64748B" keyboardType="decimal-pad" />
                </>
              )}
              <Pressable style={[styles.button, saving && { opacity: 0.5 }]} onPress={finish} disabled={saving} accessibilityRole="button">
                <Text style={styles.buttonText}>Done</Text>
              </Pressable>
            </ScrollView>
          ) : at.stage === "answer" ? (
            <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
              <Text style={styles.kicker}>{title}</Text>
              <Text style={styles.big}>Time! Stop.</Text>
              {at.left > 0 ? (
                <Text style={[styles.line, { color: themeText(BRAND_GOLD) }]}>{at.left} seconds to put it in</Text>
              ) : (
                <Text style={styles.line}>The 30 seconds are up. You can still save it, and it's marked as put in late. Type what the machine showed when the time ran out.</Text>
              )}
              <Text style={styles.label}>{unit === "m" ? "Distance covered (metres)" : "Calories burned"}</Text>
              <TextInput
                style={[styles.input, styles.answer]}
                value={value}
                onChangeText={setValue}
                placeholder={unit === "m" ? "e.g. 7006" : "e.g. 250"}
                placeholderTextColor="#64748B"
                keyboardType="decimal-pad"
                autoFocus
              />
              <Pressable style={[styles.button, saving && { opacity: 0.5 }]} onPress={save} disabled={saving} accessibilityRole="button">
                {saving ? <ActivityIndicator color={themeText("#0B1426")} /> : <Text style={styles.buttonText}>Save</Text>}
              </Pressable>
              <Pressable
                style={styles.quiet}
                onPress={() => {
                  setUnit(unit === "m" ? "cal" : "m");
                  setValue("");
                }}
              >
                <Text style={styles.quietText}>{unit === "m" ? "No distance on this machine? Use calories" : "Use distance instead"}</Text>
              </Pressable>
              <Pressable style={styles.quiet} onPress={leave}>
                <Text style={styles.quietText}>Leave without saving</Text>
              </Pressable>
            </ScrollView>
          ) : (
            <View style={styles.run}>
              <Text style={styles.kicker}>{title}</Text>
              <Text style={styles.state}>{at.stage === "count-in" ? "Get ready" : "Go!"}</Text>
              <Text style={[styles.clock, at.stage === "count-in" && { color: themeText(BRAND_GOLD) }]} numberOfLines={1} adjustsFontSizeToFit>
                {at.stage === "count-in" ? at.left : formatClock(at.left)}
              </Text>
              {at.stage === "running" && (
                <View style={styles.track}>
                  <View style={[styles.fill, { width: `${Math.min(100, ((now - test.startsAt) / (test.seconds * 1000)) * 100)}%` }]} />
                </View>
              )}
              {bpm != null && <Text style={styles.bpm}>❤️ {bpm}</Text>}
              <Text style={styles.line}>When the time is up you have {ANSWER_SECONDS} seconds to put in your distance.</Text>
              <View style={styles.controls}>
                <Pressable
                  style={styles.control}
                  onPress={() => {
                    setSound(!sound);
                    setTimerSoundOn(!sound);
                  }}
                  accessibilityLabel={sound ? "Turn sound off" : "Turn sound on"}
                >
                  <Text style={styles.controlText}>{sound ? "🔊" : "🔇"}</Text>
                </Pressable>
                <Pressable style={styles.control} onPress={stop} accessibilityRole="button">
                  <Text style={styles.controlText}>Stop the test</Text>
                </Pressable>
              </View>
            </View>
          )}
        </ModalSafeArea>
      </KeyboardSafe>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// The heart rate monitor
// ---------------------------------------------------------------------------

type Strap = ReturnType<typeof useStrap>;

function useStrap() {
  const supported = useMemo(() => strapSupported(), []);
  const [last, setLast] = useState<FoundStrap | null>(null);
  const [found, setFound] = useState<FoundStrap[]>([]);
  const [state, setState] = useState<"off" | "scanning" | "connecting" | "on">("off");
  const [bpm, setBpm] = useState<number | null>(null);
  const [name, setName] = useState("");
  const conn = useRef<StrapConnection | null>(null);
  const stopScan = useRef<() => void>(() => undefined);
  const lastAt = useRef(0);
  const gone = useRef(false);

  useEffect(() => {
    if (!supported) return;
    lastStrap().then(setLast);
    const stopReading = onHeartRateReading((b) => {
      lastAt.current = Date.now();
      setBpm(b);
      // Already connected by the ❤️ HR speedometer: use that one.
      const s = connectedStrap();
      if (s) setName(s.name);
      setState("on");
    });
    // An old number would look live.
    const quiet = setInterval(() => Date.now() - lastAt.current > 8000 && setBpm(null), 2000);
    return () => {
      gone.current = true;
      stopReading();
      clearInterval(quiet);
      stopScan.current();
      conn.current?.disconnect();
    };
  }, [supported]);

  const open = useCallback(async (s: FoundStrap, again: boolean) => {
    const c = await connectStrap(
      s,
      () => undefined,
      () => {
        // Dropped out: keep trying, the test carries on without it.
        conn.current = null;
        setTimeout(() => !gone.current && !connectedStrap() && open(s, true), 3000);
      },
    );
    if (gone.current) return c?.disconnect();
    if (c) {
      conn.current = c;
      setName(s.name);
      return setState("on");
    }
    if (again) return void setTimeout(() => !gone.current && !connectedStrap() && open(s, true), 5000);
    setState("off");
    Alert.alert("Couldn't connect", "Make sure it's on (wet the strap pads, or turn on broadcast on the watch), keep it close and try again. You can also do the test without it.");
  }, []);

  const connect = (s: FoundStrap) => {
    stopScan.current();
    setState("connecting");
    open(s, false);
  };

  const scan = async () => {
    setFound([]);
    setState("scanning");
    stopScan.current = await scanForStraps(
      (s) => setFound((f) => [...f, s]),
      (p) => {
        setState("off");
        Alert.alert("Couldn't look for monitors", p === "bluetooth_off" ? "Bluetooth is off. Turn it on, then try again." : p === "permission" ? "Allow Bluetooth for Daily Evolution in your phone's settings, then try again." : p === "old_android" ? "Heart rate monitors need Android 12 or newer. This phone has an older version of Android." : "Please try again.");
      },
    );
  };

  const stopLooking = () => {
    stopScan.current();
    setState("off");
  };

  return { supported, last, found, state, bpm, name, connect, scan, stopLooking };
}

function StrapRow({ strap }: { strap: Strap }) {
  const { state, last } = strap;
  return (
    <View>
      <Text style={styles.label}>Heart rate monitor (if you have one)</Text>
      {state === "on" ? (
        <Text style={styles.connected}>
          ❤️ {strap.name || "Connected"}
          {strap.bpm != null ? ` · ${strap.bpm}` : " · waiting for a heart rate"}
        </Text>
      ) : state === "connecting" ? (
        <ActivityIndicator color={themeText(BRAND_GOLD)} style={{ alignSelf: "flex-start" }} />
      ) : (
        <View style={styles.chips}>
          {state === "scanning" ? (
            <>
              {strap.found.map((s) => (
                <Chip key={s.id} label={`❤️ ${s.name}`} on={false} onPress={() => strap.connect(s)} />
              ))}
              <Chip label={strap.found.length ? "Stop looking" : "Looking… tap to stop"} on={false} onPress={strap.stopLooking} />
            </>
          ) : (
            <>
              {last && <Chip label={`❤️ Connect ${last.name}`} on={false} onPress={() => strap.connect(last)} />}
              <Chip label={last ? "Find another one" : "❤️ Find my monitor"} on={false} onPress={strap.scan} />
            </>
          )}
        </View>
      )}
    </View>
  );
}

function Chip({ label, on, onPress, fill }: { label: string; on: boolean; onPress: () => void; /** Share the row evenly. */ fill?: boolean }) {
  return (
    <Pressable style={[styles.chip, fill && styles.chipFill, on && styles.chipOn]} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }}>
      <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

const styles = themedStyles({
  label: { color: "#CBD5E1", fontSize: 13, fontWeight: "600", marginTop: 14, marginBottom: 6 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { borderWidth: 1, borderColor: "#334155", borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9 },
  chipFill: { flexGrow: 1, flexBasis: 60, paddingHorizontal: 4, alignItems: "center" },
  chipOn: { backgroundColor: BRAND_GOLD, borderColor: BRAND_GOLD },
  chipText: { color: "#E2E8F0", fontSize: 14 },
  chipTextOn: { color: "#0B1426", fontWeight: "700" },
  connected: { color: "#22C55E", fontSize: 14, fontWeight: "700" },
  note: { color: "#94A3B8", fontSize: 13, lineHeight: 18, marginTop: 12 },
  input: { backgroundColor: "#0F172A", color: "#fff", borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, marginTop: 6 },
  answer: { fontSize: 32, fontWeight: "800", textAlign: "center", paddingVertical: 14 },
  button: { backgroundColor: BRAND_GOLD, borderRadius: 10, paddingVertical: 14, alignItems: "center", marginTop: 14 },
  buttonText: { color: "#0B1426", fontWeight: "800", fontSize: 17 },
  screen: { flex: 1, backgroundColor: "#0F172A" },
  page: { padding: 24, paddingBottom: 40 },
  run: { flex: 1, padding: 24, justifyContent: "center", alignItems: "center" },
  kicker: { color: BRAND_GOLD, fontWeight: "800", fontSize: 16, textAlign: "center" },
  state: { color: "#fff", fontWeight: "800", fontSize: 26, marginTop: 10 },
  big: { color: "#fff", fontWeight: "800", fontSize: 40, textAlign: "center", marginTop: 8 },
  line: { color: "#E2E8F0", fontSize: 16, lineHeight: 22, textAlign: "center", marginTop: 10 },
  clock: { color: "#fff", fontSize: 96, fontWeight: "800", marginVertical: 14, fontVariant: ["tabular-nums"] },
  track: { alignSelf: "stretch", height: 8, borderRadius: 4, backgroundColor: "#1E293B", overflow: "hidden" },
  fill: { height: 8, backgroundColor: BRAND_GOLD },
  bpm: { color: "#fff", fontSize: 28, fontWeight: "800", marginTop: 16 },
  controls: { flexDirection: "row", gap: 12, marginTop: 28 },
  control: { backgroundColor: "#1E293B", borderRadius: 10, paddingVertical: 12, paddingHorizontal: 18 },
  controlText: { color: "#fff", fontWeight: "700", fontSize: 16 },
  quiet: { alignItems: "center", paddingVertical: 12 },
  quietText: { color: "#94A3B8", fontSize: 14, fontWeight: "600" },
});
