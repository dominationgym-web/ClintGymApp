import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Modal, Text, View } from "react-native";
import Pressable from "@/components/Pressable";
import { ScrollView } from "@/components/ScrollView";
import TextInput from "@/components/TextInput";
import KeyboardSafe from "@/components/KeyboardSafe";
import ProgressChart, { fmt } from "@/components/ProgressChart";
import { supabase } from "@/lib/supabase";
import { todayIso } from "@/lib/dates";
import { BRAND_GOLD } from "@/lib/brand";
import { addDays } from "@/lib/programSchedule";
import {
  BODY_MEASURES,
  CARDIO_MACHINES,
  WEIGH_IN_OPTIONS,
  bodyEntry,
  bodySeries,
  cardioChoices,
  cardioEntry,
  cardioSeries,
  heartRateOk,
  compare,
  liftChoices,
  liftSeries,
  parseTime,
  testKey,
  timeText,
  sinceMonths,
  weighInDueIn,
  type Better,
  type BodyMeasureKey,
  type BodyStat,
  type CardioMeasure,
  type CardioTest,
  type LiftLog,
  type Point,
  type WeighInEvery,
} from "@/lib/progress";
import { HABITS, compareMonths, habitSeries, habitValue, monthName, monthlyStats, type HabitKey, type MonthlyRow } from "@/lib/checkinMonthly";
import { themeText, themedStyles } from "@/lib/theme";
import FitnessTest from "@/components/FitnessTest";
import SafeBottom from "@/components/SafeBottom";
import OptionsSheet from "@/components/OptionsSheet";
import { DURATION } from "@/lib/motion";
import { mealsFollowWeight } from "@/lib/mealsFollowWeight";
import { looksWrong } from "@/lib/weightUpdate";
import { toast } from "@/lib/toast";

// The Progress section (0143, GRIZZ 2026-10-22). Three pages you tap between,
// each one graph: main lifts from the training log, timed cardio tests, and
// weight and measurements. The client sees it on their Profile, the trainer
// on the client's Training tab, where they also set how often to weigh in.
// A fourth page shows check-in habits month by month (GRIZZ, 2026-10-31).
type Page = "strength" | "cardio" | "body" | "checkin";
const RANGES: { label: string; months: number | null }[] = [
  { label: "3 months", months: 3 },
  { label: "6 months", months: 6 },
  { label: "1 year", months: 12 },
  { label: "All", months: null },
];

// Entries shown at a time in the "Fix a mistake" list, so it never needs scrolling.
const LIST_STEP = 5;

export default function ProgressCard({
  clientId,
  role,
  onBodySaved,
}: {
  clientId: string;
  role: "client" | "trainer";
  /** A weigh-in was saved: the client's details have the new weight now (0253). */
  onBodySaved?: () => void;
}) {
  const today = todayIso();
  const [page, setPage] = useState<Page>("strength");
  const [range, setRange] = useState<number | null>(null);
  const [logs, setLogs] = useState<LiftLog[] | null>(null);
  const [tests, setTests] = useState<CardioTest[]>([]);
  const [stats, setStats] = useState<BodyStat[]>([]);
  const [every, setEvery] = useState<WeighInEvery | null>(null);
  const [lift, setLift] = useState<string | null>(null);
  const [cardio, setCardio] = useState<string | null>(null);
  const [measure, setMeasure] = useState<CardioMeasure>("distance");
  const [testing, setTesting] = useState(false);
  const [body, setBody] = useState<BodyMeasureKey>("weight_kg");
  const [adding, setAdding] = useState<"cardio" | "body" | null>(null);
  // Fix or delete a wrong entry (GRIZZ, 2026-12-26). "all" lists the newest
  // ones; a day lists what was logged on the dot that was held.
  const [picking, setPicking] = useState<"all" | string | null>(null);
  const [from, setFrom] = useState(0);
  const [fixTest, setFixTest] = useState<CardioTest | null>(null);
  const [fixStat, setFixStat] = useState<BodyStat | null>(null);
  const [checkins, setCheckins] = useState<MonthlyRow[]>([]);
  const [month, setMonth] = useState<string | null>(null);
  const [habit, setHabit] = useState<HabitKey>("alcoholDays");

  const load = useCallback(async () => {
    const all: LiftLog[] = [];
    for (let from = 0; from < 20000; from += 1000) {
      const { data } = await supabase
        .from("workout_logs")
        .select("exercise_name, log_date, weight_kg, reps, warm_up")
        .eq("client_id", clientId)
        .order("id")
        .range(from, from + 999);
      all.push(...((data as LiftLog[] | null) ?? []));
      if (!data || data.length < 1000) break;
    }
    const [t, s, c, k] = await Promise.all([
      supabase.from("client_cardio_tests").select("*").eq("client_id", clientId).order("test_date"),
      supabase.from("client_body_stats").select("*").eq("client_id", clientId).order("measured_on"),
      supabase.from("clients").select("weigh_in_every").eq("id", clientId).maybeSingle(),
      supabase
        .from("checkins")
        .select("checkin_date, alcohol_units, water_litres, sleep_bed_time, sleep_asleep_time, sleep_wake_time, sleep_quality, high_gi_count, wound_down, pain_status, fatigue_status, mental_status")
        .eq("client_id", clientId)
        .order("checkin_date", { ascending: false })
        .limit(800),
    ]);
    const rows = (k.data as MonthlyRow[] | null) ?? [];
    setCheckins(rows);
    // Nothing lifted yet but check-ins done (e.g. a live client): open on those.
    if (!all.length && rows.length) setPage((p) => (p === "strength" ? "checkin" : p));
    setLogs(all);
    setTests((t.data as CardioTest[] | null) ?? []);
    setStats((s.data as BodyStat[] | null) ?? []);
    setEvery((c.data?.weigh_in_every as WeighInEvery | null) ?? null);
  }, [clientId]);

  useEffect(() => {
    load();
  }, [load]);

  const lifts = useMemo(() => liftChoices(logs ?? []), [logs]);
  const cardios = useMemo(() => cardioChoices(tests), [tests]);
  const liftNow = lift && lifts.some((l) => l.key === lift) ? lift : lifts[0]?.key ?? null;
  const cardioNow = cardio && cardios.some((c) => c.key === cardio) ? cardio : cardios[0]?.key ?? null;

  const setSchedule = async (key: WeighInEvery | null) => {
    const { error } = await supabase.from("clients").update({ weigh_in_every: key, weigh_in_reminded_on: null }).eq("id", clientId);
    if (error) Alert.alert("Couldn't save it", error.message);
    else setEvery(key);
  };

  if (!logs) return <ActivityIndicator color={themeText(BRAND_GOLD)} style={{ marginVertical: 12 }} />;

  const months = monthlyStats(checkins, [...stats].reverse().find((s) => s.weight_kg != null)?.weight_kg ?? null);
  const monthIdx = months.length ? Math.max(0, month ? months.findIndex((m) => m.month === month) : months.length - 1) : -1;
  // Heart rate only shows for tests that have one.
  const hasHeart = !!cardioNow && cardioSeries(tests, cardioNow, "heart").length > 0;
  const shownMeasure: CardioMeasure = measure === "heart" && !hasHeart ? "distance" : measure;
  let points: Point[] = [];
  let unit = "";
  let better: Better = "up";
  if (page === "strength" && liftNow) {
    const s = liftSeries(logs, liftNow);
    points = s.points;
    unit = s.unit;
  } else if (page === "cardio" && cardioNow) {
    points = cardioSeries(tests, cardioNow, shownMeasure);
    unit = shownMeasure === "distance" ? "m" : shownMeasure === "calories" ? "cal" : "bpm";
    // A lower heart rate is only fitter at the same distance, so it's not marked good or bad.
    if (shownMeasure === "heart") better = null;
  } else if (page === "body") {
    points = bodySeries(stats, body);
    unit = BODY_MEASURES.find((m) => m.key === body)!.unit;
    better = null;
  } else if (page === "checkin") {
    points = habitSeries(months, habit);
    unit = HABITS.find((h) => h.key === habit)!.unit;
    better = HABITS.find((h) => h.key === habit)!.better;
  }
  points = sinceMonths(points, range, today);
  const cmp = compare(points, better);
  const lastWeight = [...stats].reverse().find((s) => s.weight_kg != null)?.measured_on ?? null;
  const dueIn = weighInDueIn(every, lastWeight, today);

  // What can be fixed on this page, newest first.
  const entries =
    page === "cardio"
      ? [...tests].reverse().map((t) => ({ day: t.test_date, ...cardioEntry(t), open: () => setFixTest(t) }))
      : page === "body"
        ? [...stats].reverse().map((s) => ({ day: s.measured_on, ...bodyEntry(s), open: () => setFixStat(s) }))
        : [];
  const listed = picking === "all" ? entries : entries.filter((e) => e.day === picking);
  const pick = (which: string) => {
    setFrom(0);
    // One entry that day: straight to it.
    const thatDay = entries.filter((e) => e.day === which);
    if (thatDay.length === 1) thatDay[0].open();
    else setPicking(which);
  };
  const holdMachine = (key: string) => {
    setCardio(key);
    const same = tests.filter((t) => testKey(t) === key);
    if (same.length === 1) setFixTest(same[0]);
    else pick("all");
  };
  const bodyChanged = () => {
    load();
    onBodySaved?.();
    // The meals follow the new weight by themselves (GRIZZ, 2026-12-23).
    mealsFollowWeight(clientId).then((matched) => {
      if (matched) toast("Meal plan up to date", "The calories and food amounts match the new weight.");
    });
  };

  return (
    <View>
      <View style={styles.tabs}>
        {(
          [
            ["strength", "💪", "Strength"],
            ["cardio", "🚴", "Cardio"],
            ["body", "⚖️", "Body"],
            ["checkin", "📋", "Check-in"],
          ] as const
        ).map(([k, icon, label]) => (
          <Pressable key={k} style={[styles.tab, page === k && styles.tabOn]} onPress={() => setPage(k)}>
            <Text style={styles.tabIcon}>{icon}</Text>
            <Text style={[styles.tabText, page === k && styles.tabTextOn]} numberOfLines={1}>
              {label}
            </Text>
          </Pressable>
        ))}
      </View>

      {page === "strength" && (
        <Chips
          items={lifts.map((l) => ({ key: l.key, label: l.label }))}
          on={liftNow}
          onPick={setLift}
          empty="No sets logged yet. Squats, leg press, pull-ups and bench show here once they're logged."
        />
      )}

      {page === "cardio" && (
        <>
          <Chips
            items={cardios}
            on={cardioNow}
            onPick={setCardio}
            // Hold the machine itself to fix its tests (GRIZZ, 2026-12-30: "bike erg" had to be SkiErg).
            onHold={holdMachine}
            empty="No cardio tests yet. Start one to begin the graph, e.g. Assault bike for 10 minutes."
          />
          {cardioNow && (
            <View style={[styles.chips, { marginTop: 6 }]}>
              {(hasHeart ? (["distance", "calories", "heart"] as const) : (["distance", "calories"] as const)).map((m) => (
                <Pressable key={m} style={[styles.smallChip, shownMeasure === m && styles.chipOn]} onPress={() => setMeasure(m)}>
                  <Text style={[styles.chipText, shownMeasure === m && styles.chipTextOn]}>{m === "distance" ? "Distance" : m === "calories" ? "Calories" : "Heart rate"}</Text>
                </Pressable>
              ))}
            </View>
          )}
        </>
      )}

      {page === "body" && (
        <>
          {role === "trainer" ? (
            <View>
              <Text style={styles.label}>Weigh-in</Text>
              <View style={styles.chips}>
                {WEIGH_IN_OPTIONS.map((o) => (
                  <Pressable key={o.key} style={[styles.smallChip, every === o.key && styles.chipOn]} onPress={() => setSchedule(every === o.key ? null : o.key)}>
                    <Text style={[styles.chipText, every === o.key && styles.chipTextOn]}>{o.label}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}
          {dueIn !== null && (
            <Text style={[styles.due, dueIn <= 0 && { color: themeText(BRAND_GOLD) }]}>
              {role === "client" ? `Your coach asks for a weigh-in ${WEIGH_IN_OPTIONS.find((o) => o.key === every)!.label.toLowerCase()}. ` : ""}
              {dueIn <= 0 ? "Weigh-in due now." : `Next weigh-in in ${dueIn} day${dueIn === 1 ? "" : "s"}.`}
            </Text>
          )}
          <View style={[styles.chips, { marginTop: 8 }]}>
            {BODY_MEASURES.filter((m) => m.key === "weight_kg" || stats.some((s) => s[m.key] != null)).map((m) => (
              <Pressable key={m.key} style={[styles.smallChip, body === m.key && styles.chipOn]} onPress={() => setBody(m.key)}>
                <Text style={[styles.chipText, body === m.key && styles.chipTextOn]}>{m.label}</Text>
              </Pressable>
            ))}
          </View>
        </>
      )}

      {page === "checkin" &&
        (monthIdx < 0 ? (
          <Text style={styles.empty}>No check-ins yet. Each month's alcohol, water, sleep and energy show here once you check in.</Text>
        ) : (
          <CheckinMonth
            months={months}
            idx={monthIdx}
            onMonth={(i) => setMonth(months[i].month)}
            habit={habit}
            onHabit={setHabit}
            current={months[monthIdx].month === `${today.slice(0, 7)}-01`}
          />
        ))}

      {(page !== "strength" || liftNow) && (page !== "cardio" || cardioNow) && (page !== "checkin" || monthIdx >= 0) && (
        <View style={{ marginTop: 12 }}>
          <ProgressChart points={points} unit={unit} color={cmp?.trend === "worse" ? "#EF4444" : cmp?.trend === "better" ? "#22C55E" : BRAND_GOLD} onHold={entries.length ? (p) => pick(p.date) : undefined} />
          {cmp && points.length > 1 && (
            <>
              <View style={styles.compare}>
                <Box label="Start" value={`${fmt(cmp.start.value)} ${unit}`} date={cmp.start.date} />
                <Box label="Best" value={`${fmt(cmp.best.value)} ${unit}`} date={cmp.best.date} />
                <Box label="Latest" value={`${fmt(cmp.latest.value)} ${unit}`} date={cmp.latest.date} />
              </View>
              <Text style={[styles.change, cmp.trend === "better" && styles.up, cmp.trend === "worse" && styles.down]}>
                {cmp.change > 0 ? "▲" : cmp.change < 0 ? "▼" : "="} {cmp.change > 0 ? "+" : ""}
                {fmt(cmp.change)} {unit}
                {cmp.pct !== null && cmp.change !== 0 ? ` (${cmp.pct > 0 ? "+" : ""}${fmt(cmp.pct)}%)` : ""} since {cmp.start.date}
              </Text>
            </>
          )}
          <View style={[styles.chips, { marginTop: 10 }]}>
            {RANGES.map((r) => (
              <Pressable key={r.label} style={[styles.smallChip, range === r.months && styles.chipOn]} onPress={() => setRange(r.months)}>
                <Text style={[styles.chipText, range === r.months && styles.chipTextOn]}>{r.label}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}

      {/* Timed in the app first (GRIZZ, 2026-12-30), so nobody rests off the clock. */}
      {page === "cardio" &&
        (testing ? (
          <View style={{ marginTop: 14 }}>
            <FitnessTest
              clientId={clientId}
              onSaved={(key, m) => {
                setCardio(key);
                setMeasure(m);
                load();
              }}
              onDone={() => setTesting(false)}
            />
          </View>
        ) : (
          <Pressable style={styles.button} onPress={() => setTesting(true)}>
            <Text style={styles.buttonText}>⏱ Do a fitness test now</Text>
          </Pressable>
        ))}
      {page === "cardio" && (
        <Pressable style={styles.fix} onPress={() => setAdding("cardio")}>
          <Text style={styles.fixText}>+ Log a test you've already done</Text>
        </Pressable>
      )}
      {page === "body" && (
        <Pressable style={styles.button} onPress={() => setAdding("body")}>
          <Text style={styles.buttonText}>+ Add weight and measurements</Text>
        </Pressable>
      )}

      {entries.length > 0 && (
        <Pressable style={styles.fix} onPress={() => pick("all")}>
          <Text style={styles.fixText}>✏️ Fix a mistake</Text>
          <Text style={styles.fixHint}>{page === "cardio" ? "or hold the machine's name or a dot on the graph" : "or hold a dot on the graph"}</Text>
        </Pressable>
      )}

      <OptionsSheet
        title={picking ? "Which one is wrong?" : null}
        subtitle="Tap it to fix or delete it."
        // The form opens once this sheet is gone: iPhones can't show one over the other.
        options={listed.slice(from, from + LIST_STEP).map((e) => ({ label: e.title, detail: [dayName(e.day, today), e.detail].filter(Boolean).join(" · "), onPress: () => setTimeout(e.open, DURATION.slow) }))}
        more={listed.length > from + LIST_STEP ? { label: "Show older ones", onPress: () => setFrom(from + LIST_STEP) } : undefined}
        onClose={() => setPicking(null)}
      />

      {(adding === "cardio" || fixTest) && (
        <CardioTestModal
          clientId={clientId}
          fixing={fixTest}
          onClose={() => {
            setAdding(null);
            setFixTest(null);
          }}
          onSaved={(key) => {
            setAdding(null);
            setFixTest(null);
            if (key) setCardio(key);
            load();
          }}
        />
      )}
      {(adding === "body" || fixStat) && (
        <BodyStatModal
          clientId={clientId}
          fixing={fixStat}
          // Checked against the last weigh-in that isn't the one being fixed.
          lastWeight={[...stats].reverse().find((s) => s.weight_kg != null && s.id !== fixStat?.id)?.weight_kg ?? null}
          onClose={() => {
            setAdding(null);
            setFixStat(null);
          }}
          onSaved={() => {
            setAdding(null);
            setFixStat(null);
            bodyChanged();
          }}
        />
      )}
    </View>
  );
}

// One month of check-in habits against the month before. Tap a habit to graph it by month.
function CheckinMonth({
  months,
  idx,
  onMonth,
  habit,
  onHabit,
  current,
}: {
  months: ReturnType<typeof monthlyStats>;
  idx: number;
  onMonth: (i: number) => void;
  habit: HabitKey;
  onHabit: (k: HabitKey) => void;
  current: boolean;
}) {
  const now = months[idx];
  const before = idx > 0 ? months[idx - 1] : null;
  const rows = compareMonths(now, before);
  return (
    <View style={{ marginTop: 12 }}>
      <View style={styles.monthNav}>
        <Pressable onPress={() => idx > 0 && onMonth(idx - 1)} hitSlop={10} style={idx === 0 && { opacity: 0.3 }}>
          <Text style={styles.monthArrow}>‹</Text>
        </Pressable>
        <Text style={styles.monthTitle}>
          {monthName(now.month)}
          {current ? " (so far)" : ""}
        </Text>
        <Pressable onPress={() => idx < months.length - 1 && onMonth(idx + 1)} hitSlop={10} style={idx === months.length - 1 && { opacity: 0.3 }}>
          <Text style={styles.monthArrow}>›</Text>
        </Pressable>
      </View>
      <Text style={styles.due}>{before ? `▲▼ against ${monthName(before.month)}. Green is better, red is worse.` : "The first month, so nothing to compare with yet."} Tap one to see it month by month.</Text>
      {rows.map((r) => (
        <Pressable key={r.habit.key} style={[styles.habitRow, habit === r.habit.key && styles.habitRowOn]} onPress={() => onHabit(r.habit.key)}>
          <Text style={styles.habitLabel}>
            {r.habit.icon} {r.habit.label}
          </Text>
          <Text style={styles.habitValue}>{habitValue(r.habit, r.now, now.values.checkins ?? 0)}</Text>
          <Text style={[styles.habitChange, r.trend === "better" && styles.up, r.trend === "worse" && styles.down]}>
            {r.change === null ? "" : r.change === 0 ? "=" : `${r.change > 0 ? "▲" : "▼"} ${fmt(Math.abs(r.change))}`}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

function Chips({
  items,
  on,
  onPick,
  onHold,
  empty,
}: {
  items: { key: string; label: string }[];
  on: string | null;
  onPick: (k: string) => void;
  onHold?: (k: string) => void;
  empty: string;
}) {
  if (!items.length) return <Text style={styles.empty}>{empty}</Text>;
  return (
    <View style={[styles.chips, { marginTop: 10 }]}>
      {items.map((i) => (
        <Pressable key={i.key} style={[styles.chip, on === i.key && styles.chipOn]} onPress={() => onPick(i.key)} onLongPress={onHold ? () => onHold(i.key) : undefined}>
          <Text style={[styles.chipText, on === i.key && styles.chipTextOn]}>{i.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function Box({ label, value, date }: { label: string; value: string; date: string }) {
  return (
    <View style={styles.box}>
      <Text style={styles.boxLabel}>{label}</Text>
      <Text style={styles.boxValue}>{value}</Text>
      <Text style={styles.boxDate}>{date}</Text>
    </View>
  );
}

const dayName = (d: string, today: string) => (d === today ? "Today" : d === addDays(today, -1) ? "Yesterday" : d);

function DayChips({ day, setDay, was }: { day: string; setDay: (d: string) => void; was?: string }) {
  const today = todayIso();
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, -i));
  // An older entry being fixed keeps its own day to pick.
  if (was && !days.includes(was)) days.push(was);
  return (
    <View style={styles.chips}>
      {days.map((d, i) => (
        <Pressable key={d} style={[styles.smallChip, day === d && styles.chipOn]} onPress={() => setDay(d)}>
          <Text style={[styles.chipText, day === d && styles.chipTextOn]}>{i === 0 ? "Today" : i === 1 ? "Yesterday" : i === 7 ? d : d.slice(5)}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const confirmDelete = (title: string, e: { title: string; detail: string }, onDelete: () => void) =>
  Alert.alert(title, [e.title, e.detail].filter(Boolean).join(", "), [
    { text: "Keep it", style: "cancel" },
    { text: "Delete", style: "destructive", onPress: onDelete },
  ]);

const num = (s: string): number | null => {
  const t = s.trim().replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? n : NaN;
};

const typed = (n: number | null | undefined) => (n == null ? "" : String(Number(n)));

function CardioTestModal({
  clientId,
  fixing,
  onClose,
  onSaved,
}: {
  clientId: string;
  /** The test being fixed; null logs a new one. */
  fixing: CardioTest | null;
  onClose: () => void;
  /** The saved test's graph, or null when it was deleted. */
  onSaved: (key: string | null) => void;
}) {
  const known = !fixing || (CARDIO_MACHINES as readonly string[]).includes(fixing.machine);
  const [machine, setMachine] = useState<string>(!fixing ? CARDIO_MACHINES[0] : known ? fixing.machine : "Other");
  const [other, setOther] = useState(known ? "" : fixing!.machine);
  const [day, setDay] = useState(fixing?.test_date ?? todayIso());
  const [time, setTime] = useState(fixing ? timeText(fixing.seconds) : "");
  const [distance, setDistance] = useState(typed(fixing?.distance_m));
  const [calories, setCalories] = useState(typed(fixing?.calories));
  const [heart, setHeart] = useState(typed(fixing?.avg_heart_rate));
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const name = machine === "Other" ? other.trim() : machine;
    const seconds = parseTime(time);
    const d = num(distance);
    const c = num(calories);
    if (!name) return Alert.alert("Check this", "Type the machine or exercise.");
    if (!seconds) return Alert.alert("Check this", "Type the time, e.g. 10 for 10 minutes or 2:30.");
    if (Number.isNaN(d) || Number.isNaN(c)) return Alert.alert("Check this", "Distance and calories must be numbers.");
    if (d === null && c === null) return Alert.alert("Check this", "Add the distance, the calories, or both.");
    const h = num(heart);
    if (h !== null && !heartRateOk(h)) return Alert.alert("Check this", "The average heart rate must be a number between 30 and 240.");
    setSaving(true);
    const values = { test_date: day, machine: name, seconds, distance_m: d, calories: c, avg_heart_rate: h === null ? null : Math.round(h) };
    const { data, error } = fixing
      ? await supabase.from("client_cardio_tests").update(values).eq("id", fixing.id).select("id")
      : await supabase.from("client_cardio_tests").insert({ client_id: clientId, ...values }).select("id");
    setSaving(false);
    if (error || !data?.length) return Alert.alert("Couldn't save it", error?.message ?? "Please try again.");
    onSaved(`${name.toLowerCase()}|${seconds}`);
  };

  const remove = () =>
    fixing &&
    confirmDelete("Delete this test?", cardioEntry(fixing), async () => {
      setSaving(true);
      const { data, error } = await supabase.from("client_cardio_tests").delete().eq("id", fixing.id).select("id");
      setSaving(false);
      if (error || !data?.length) return Alert.alert("Couldn't delete it", error?.message ?? "Please try again.");
      onSaved(null);
    });

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardSafe>
        <View style={styles.backdrop}>
          <ScrollView style={styles.sheet} contentContainerStyle={{ paddingBottom: 32 }} keyboardShouldPersistTaps="handled">
            <Text style={styles.sheetTitle}>{fixing ? "Fix this cardio test" : "Log a cardio test"}</Text>
            <Text style={styles.helper}>Do the same machine for the same time each test, so the graph compares like with like.</Text>
            <Text style={styles.label}>Machine</Text>
            <View style={styles.chips}>
              {[...CARDIO_MACHINES, "Other"].map((m) => (
                <Pressable key={m} style={[styles.smallChip, machine === m && styles.chipOn]} onPress={() => setMachine(m)}>
                  <Text style={[styles.chipText, machine === m && styles.chipTextOn]}>{m}</Text>
                </Pressable>
              ))}
            </View>
            {machine === "Other" && (
              <TextInput style={styles.input} value={other} onChangeText={setOther} placeholder="Which machine or exercise?" placeholderTextColor="#64748B" maxLength={60} />
            )}
            <Text style={styles.label}>When?</Text>
            <DayChips day={day} setDay={setDay} was={fixing?.test_date} />
            <Text style={styles.label}>Time (minutes, or min:sec)</Text>
            <TextInput style={styles.input} value={time} onChangeText={setTime} placeholder="e.g. 10 or 2:30" placeholderTextColor="#64748B" keyboardType="numbers-and-punctuation" />
            <Text style={styles.label}>Distance covered (metres)</Text>
            <TextInput style={styles.input} value={distance} onChangeText={setDistance} placeholder="e.g. 3200" placeholderTextColor="#64748B" keyboardType="decimal-pad" />
            <Text style={styles.label}>Calories burned</Text>
            <TextInput style={styles.input} value={calories} onChangeText={setCalories} placeholder="e.g. 150" placeholderTextColor="#64748B" keyboardType="decimal-pad" />
            <Text style={styles.label}>Average heart rate (if you have it)</Text>
            <TextInput style={styles.input} value={heart} onChangeText={setHeart} placeholder="e.g. 145" placeholderTextColor="#64748B" keyboardType="number-pad" />
            <Pressable style={[styles.button, saving && { opacity: 0.5 }]} onPress={save} disabled={saving}>
              <Text style={styles.buttonText}>{fixing ? "Save the change" : "Save"}</Text>
            </Pressable>
            {fixing && (
              <Pressable style={styles.remove} onPress={remove} disabled={saving}>
                <Text style={styles.removeText}>🗑 Delete this</Text>
              </Pressable>
            )}
            <Pressable style={styles.cancel} onPress={onClose}>
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
            <SafeBottom />
          </ScrollView>
        </View>
      </KeyboardSafe>
    </Modal>
  );
}

function BodyStatModal({
  clientId,
  fixing,
  lastWeight,
  onClose,
  onSaved,
}: {
  clientId: string;
  /** The weigh-in being fixed; null adds a new one. */
  fixing: BodyStat | null;
  lastWeight: number | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [day, setDay] = useState(fixing?.measured_on ?? todayIso());
  const [values, setValues] = useState<Partial<Record<BodyMeasureKey, string>>>(
    fixing ? Object.fromEntries(BODY_MEASURES.map((m) => [m.key, typed(fixing[m.key])])) : {},
  );
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const row: Record<string, number> = {};
    for (const m of BODY_MEASURES) {
      const n = num(values[m.key] ?? "");
      if (Number.isNaN(n)) return Alert.alert("Check this", `${m.label} must be a number.`);
      if (n !== null) row[m.key] = n;
    }
    if (!Object.keys(row).length) return Alert.alert("Check this", "Add your weight or at least one measurement.");
    // The calories and meals follow the weight, so a slip like 57 for 87 is asked about first.
    if (row.weight_kg != null && looksWrong(row.weight_kg, lastWeight == null ? null : Number(lastWeight))) {
      if (row.weight_kg < 25 || row.weight_kg > 400) return Alert.alert("Check the weight", "Type the weight in kilograms, for example 82.5.");
      return Alert.alert("Is this weight right?", `You typed ${row.weight_kg} kg. The last one was ${Number(lastWeight)} kg.`, [
        { text: "Change it", style: "cancel" },
        { text: "Yes, save it", onPress: () => store(row) },
      ]);
    }
    await store(row);
  };

  const store = async (row: Record<string, number>) => {
    setSaving(true);
    // A box emptied while fixing is taken off that weigh-in.
    const all = Object.fromEntries(BODY_MEASURES.map((m) => [m.key, row[m.key] ?? null]));
    const { data, error } = fixing
      ? await supabase.from("client_body_stats").update({ measured_on: day, ...all }).eq("id", fixing.id).select("id")
      : await supabase.from("client_body_stats").insert({ client_id: clientId, measured_on: day, ...row }).select("id");
    if (error || !data?.length) {
      setSaving(false);
      return Alert.alert("Couldn't save it", error?.message ?? "Please try again.");
    }
    await backToLatestWeight();
    setSaving(false);
    onSaved();
  };

  // The wrong weight may be on their details and meals already: go back to the
  // latest right one (0255).
  const backToLatestWeight = async () => {
    if (fixing?.weight_kg == null) return;
    const { data, error } = await supabase.rpc("follow_latest_weight", { p_client: clientId });
    if (error) Alert.alert("Check the weight", "It's changed here, but the calories may still use the old weight. Add the right weight to update them.");
    else if (data == null) Alert.alert("Add the right weight", "The calories still use the weight that was taken out. Add the right one and they update by themselves.");
  };

  const remove = () =>
    fixing &&
    confirmDelete("Delete this weigh-in?", bodyEntry(fixing), async () => {
      setSaving(true);
      const { data, error } = await supabase.from("client_body_stats").delete().eq("id", fixing.id).select("id");
      if (error || !data?.length) {
        setSaving(false);
        return Alert.alert("Couldn't delete it", error?.message ?? "Please try again.");
      }
      await backToLatestWeight();
      setSaving(false);
      onSaved();
    });

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardSafe>
        <View style={styles.backdrop}>
          <ScrollView style={styles.sheet} contentContainerStyle={{ paddingBottom: 32 }} keyboardShouldPersistTaps="handled">
            <Text style={styles.sheetTitle}>{fixing ? "Fix this weigh-in" : "Weight and measurements"}</Text>
            <Text style={styles.helper}>Weigh in the same way each time: first thing in the morning, after the toilet, before eating. Leave out anything you didn't measure.</Text>
            <Text style={styles.label}>When?</Text>
            <DayChips day={day} setDay={setDay} was={fixing?.measured_on} />
            <View style={styles.grid}>
              {BODY_MEASURES.map((m) => (
                <View key={m.key} style={styles.gridCell}>
                  <Text style={styles.label}>
                    {m.label} ({m.unit})
                  </Text>
                  <TextInput
                    style={styles.input}
                    value={values[m.key] ?? ""}
                    onChangeText={(t) => setValues((v) => ({ ...v, [m.key]: t }))}
                    keyboardType="decimal-pad"
                    placeholderTextColor="#64748B"
                  />
                </View>
              ))}
            </View>
            <Pressable style={[styles.button, saving && { opacity: 0.5 }]} onPress={save} disabled={saving}>
              <Text style={styles.buttonText}>{fixing ? "Save the change" : "Save"}</Text>
            </Pressable>
            {fixing && (
              <Pressable style={styles.remove} onPress={remove} disabled={saving}>
                <Text style={styles.removeText}>🗑 Delete this</Text>
              </Pressable>
            )}
            <Pressable style={styles.cancel} onPress={onClose}>
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
            <SafeBottom />
          </ScrollView>
        </View>
      </KeyboardSafe>
    </Modal>
  );
}

const styles = themedStyles({
  tabs: { flexDirection: "row", gap: 6 },
  tab: { flex: 1, borderWidth: 1, borderColor: "#334155", borderRadius: 10, paddingVertical: 7, paddingHorizontal: 2, alignItems: "center" },
  tabOn: { backgroundColor: BRAND_GOLD, borderColor: BRAND_GOLD },
  tabText: { color: "#E2E8F0", fontWeight: "700", fontSize: 12 },
  tabIcon: { fontSize: 16 },
  tabTextOn: { color: "#0B1426" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { borderWidth: 1, borderColor: "#334155", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  smallChip: { borderWidth: 1, borderColor: "#334155", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  chipOn: { backgroundColor: BRAND_GOLD, borderColor: BRAND_GOLD },
  chipText: { color: "#E2E8F0", fontSize: 13 },
  chipTextOn: { color: "#0B1426", fontWeight: "700" },
  empty: { color: "#94A3B8", fontSize: 13, marginTop: 12 },
  label: { color: "#CBD5E1", fontSize: 13, fontWeight: "600", marginTop: 12, marginBottom: 6 },
  due: { color: "#94A3B8", fontSize: 13, marginTop: 8 },
  compare: { flexDirection: "row", gap: 6, marginTop: 12 },
  box: { flex: 1, backgroundColor: "#0F172A", borderRadius: 8, padding: 8, alignItems: "center" },
  boxLabel: { color: "#94A3B8", fontSize: 11 },
  boxValue: { color: "#fff", fontWeight: "800", fontSize: 15, marginTop: 2 },
  boxDate: { color: "#64748B", fontSize: 10, marginTop: 2 },
  change: { color: "#CBD5E1", fontWeight: "700", marginTop: 8 },
  up: { color: "#22C55E" },
  monthNav: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  monthArrow: { color: BRAND_GOLD, fontSize: 28, fontWeight: "700", paddingHorizontal: 10 },
  monthTitle: { color: "#fff", fontSize: 16, fontWeight: "800" },
  habitRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8, paddingHorizontal: 8, borderRadius: 8, marginTop: 4 },
  habitRowOn: { backgroundColor: "#0F172A" },
  habitLabel: { flex: 1, color: "#E2E8F0", fontSize: 13 },
  habitValue: { color: "#fff", fontWeight: "700", fontSize: 13 },
  habitChange: { width: 52, textAlign: "right", color: "#94A3B8", fontWeight: "700", fontSize: 13 },
  down: { color: "#EF4444" },
  button: { backgroundColor: BRAND_GOLD, borderRadius: 10, paddingVertical: 12, alignItems: "center", marginTop: 12 },
  buttonText: { color: "#0B1426", fontWeight: "700", fontSize: 15 },
  fix: { alignItems: "center", paddingVertical: 10, marginTop: 4 },
  fixText: { color: BRAND_GOLD, fontWeight: "700", fontSize: 14 },
  fixHint: { color: "#94A3B8", fontSize: 12, marginTop: 2 },
  remove: { borderRadius: 10, borderWidth: 1.5, borderColor: "#EF4444", paddingVertical: 11, alignItems: "center", marginTop: 10 },
  removeText: { color: "#F87171", fontWeight: "800", fontSize: 15 },
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.6)" },
  sheet: { flexGrow: 0, maxHeight: "92%", backgroundColor: "#1E293B", borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 20 },
  sheetTitle: { color: "#fff", fontWeight: "700", fontSize: 18 },
  helper: { color: "#94A3B8", fontSize: 12, marginTop: 4 },
  input: { backgroundColor: "#0F172A", color: "#fff", borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  gridCell: { width: "47%" },
  cancel: { alignItems: "center", paddingVertical: 12 },
  cancelText: { color: "#94A3B8", fontSize: 15 },
});

