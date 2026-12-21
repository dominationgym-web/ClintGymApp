import React from "react";
import { Text, View } from "react-native";
import Pressable from "@/components/Pressable";
import { BRAND_GOLD } from "@/lib/brand";
import { DELOAD_BLUE } from "@/lib/deload";
import { STABILITY_PURPLE, type StabilityCalendarItem } from "@/lib/stabilityCalendar";
import { CALENDAR_WEEKDAYS, FUNCTIONAL_TEAL, weekDates, weekLabel, type CalendarMove } from "@/lib/trainingCalendar";
import { themeBg, themeText, themedStyles } from "@/lib/theme";

const RECOVERY_GREEN = "#4ADE80";

export type WeekDayPlan = {
  /** The day's main workout and the body parts it trains. */
  main?: { title: string; parts: string; deload: boolean; addOns?: string };
  /** Extra sessions on the day; functional ones (mobility, flexibility) show in teal. */
  extras: { title: string; functional: boolean }[];
};

// The client's week, Monday to Sunday (GRIZZ, 2026-10-18): one big slot per
// day with the workout and the body parts it trains in gold, mobility and
// flexibility in teal, stability in purple and recovery in green, so they can
// see the whole week at a glance. A deload week's workouts are in blue. Days
// trained carry a green, orange or red dot (0076). Tap a day for its details.
export default function WeekCalendar({
  monday,
  onChangeWeek,
  today,
  selected,
  onPressDay,
  plans,
  marks,
  moves,
  swaps,
  recovery,
  stability,
  client = false,
  logged,
  belowDay,
  coachAway,
  emptyWeekText,
}: {
  monday: string;
  onChangeWeek: (direction: -1 | 1) => void;
  today: string;
  selected?: string | null;
  onPressDay?: (date: string) => void;
  plans: Record<string, WeekDayPlan>;
  marks?: Record<string, { color: string; star: boolean; live?: boolean; done?: boolean }>;
  moves?: Record<string, CalendarMove>;
  /** Days whose workout the client swapped with another day (0167), with the line to show. */
  swaps?: Record<string, string>;
  recovery?: Record<string, { label: string; done: boolean }[]>;
  stability?: Record<string, StabilityCalendarItem[]>;
  /** The client's own calendar, so the words speak to them. */
  client?: boolean;
  /** Days the client logged sets on, tagged on the trainer's calendar. */
  logged?: Record<string, boolean>;
  /** Shown right under the selected day, so it opens where the trainer tapped. */
  belowDay?: (date: string) => React.ReactNode;
  /** Days the coach is on holiday (0205), shown in the day's slot. */
  coachAway?: Record<string, boolean>;
  /** When given, a week with nothing on any day shows this one line instead of seven "Rest" rows (app review, 2026-12-21). */
  emptyWeekText?: string;
}) {
  const days = weekDates(monday);
  const thisWeek = days.includes(today);
  const isEmpty = (date: string) => {
    const plan = plans[date] ?? { extras: [] };
    const main = moves?.[date] === "missed" ? undefined : plan.main;
    const mark = marks?.[date];
    return (
      !coachAway?.[date] && !main && !mark?.live && !(client && mark?.done) && !(!client && logged?.[date]) &&
      plan.extras.length === 0 && (recovery?.[date] ?? []).length === 0 && (stability?.[date] ?? []).length === 0
    );
  };
  const wholeWeekEmpty = !!emptyWeekText && days.every(isEmpty);
  return (
    <View>
      <View style={styles.header}>
        <Pressable onPress={() => onChangeWeek(-1)} hitSlop={12} accessibilityLabel="Previous week">
          <Text style={styles.arrow}>‹</Text>
        </Pressable>
        <View style={{ alignItems: "center" }}>
          <Text style={styles.week}>{thisWeek ? "This week" : weekLabel(monday)}</Text>
          {thisWeek && <Text style={styles.weekDates}>{weekLabel(monday)}</Text>}
        </View>
        <Pressable onPress={() => onChangeWeek(1)} hitSlop={12} accessibilityLabel="Next week">
          <Text style={styles.arrow}>›</Text>
        </Pressable>
      </View>
      {wholeWeekEmpty && <Text style={styles.emptyWeek}>{emptyWeekText}</Text>}
      {!wholeWeekEmpty && days.map((date, i) => {
        const plan = plans[date] ?? { extras: [] };
        const move = moves?.[date];
        const main = move === "missed" ? undefined : plan.main;
        const mark = marks?.[date];
        const rec = recovery?.[date] ?? [];
        const stab = stability?.[date] ?? [];
        const away = !!coachAway?.[date];
        const empty = isEmpty(date);
        return (
          <React.Fragment key={date}>
          <Pressable
            style={[
              styles.day,
              main && (main.deload ? styles.deloadDay : styles.trainingDay),
              date === today && styles.today,
              date === selected && styles.selected,
              date < today && !mark && styles.past,
            ]}
            onPress={onPressDay ? () => onPressDay(date) : undefined}
            disabled={!onPressDay}
            accessibilityRole={onPressDay ? "button" : undefined}
          >
            <View style={styles.dateCol}>
              <Text style={[styles.weekday, date === today && styles.todayText]}>{CALENDAR_WEEKDAYS[i]}</Text>
              <Text style={[styles.dayNumber, date === today && styles.todayText]}>{Number(date.slice(8))}</Text>
              {mark && (
                <View style={styles.markRow}>
                  <View style={[styles.markDot, { backgroundColor: themeBg(mark.color) }]} />
                  {mark.star && <Text style={styles.star}>⭐</Text>}
                </View>
              )}
            </View>
            <View style={{ flex: 1, gap: 3 }}>
              {main && (
                <View>
                  {/* Two lines so long program names read in full, not "Intermediat…" (design review round 2). */}
                  <Text style={[styles.mainTitle, main.deload && { color: themeText(DELOAD_BLUE) }]} numberOfLines={2}>
                    {main.deload ? "Deload · " : "🏋️ "}
                    {main.title}
                  </Text>
                  {main.parts ? <Text style={styles.parts}>{main.parts}</Text> : null}
                  {/* The client's abs and extra cardio, on the trainer's calendar (GRIZZ, 2026-10-22). */}
                  {main.addOns ? <Text style={styles.addOns}>{main.addOns}</Text> : null}
                </View>
              )}
              {away ? (
                <Text style={[styles.tag, { color: themeText("#38BDF8") }]} numberOfLines={1}>
                  {client ? "🌴 Your coach is away" : "🌴 You're on holiday"}
                </Text>
              ) : null}
              {/* A live session with the coach, in the day's slot (GRIZZ, 2026-10-27). */}
              {mark?.live && (
                <Text style={[styles.tag, { color: themeText("#22C55E") }]} numberOfLines={1}>
                  {client ? "Live with your coach · tap to see" : "Live session with you"}
                </Text>
              )}
              {client && mark?.done && !mark.live && !main && (
                <Text style={[styles.tag, { color: themeText("#22C55E") }]} numberOfLines={1}>
                  ✅ Workout done · tap to see
                </Text>
              )}
              {move ? (
                <Text style={[styles.moved, { color: themeText(move === "missed" ? "#EF4444" : "#22C55E") }]}>
                  {move === "missed" ? "Moved to the weekend" : "Caught up today"}
                </Text>
              ) : null}
              {swaps?.[date] ? <Text style={[styles.moved, { color: themeText(BRAND_GOLD) }]}>{swaps[date]}</Text> : null}
              {plan.extras.map((x, j) => (
                <Text key={`x${j}`} style={[styles.tag, { color: themeText(x.functional ? FUNCTIONAL_TEAL : BRAND_GOLD) }]} numberOfLines={1}>
                  {x.functional ? "🤸" : "➕"} {x.title}
                </Text>
              ))}
              {stab.map((s) => (
                <Text key={`s${s.programId}`} style={[styles.tag, { color: themeText(STABILITY_PURPLE) }]} numberOfLines={1}>
                  {s.done ? "✓" : "🧘"} {s.label} stability
                </Text>
              ))}
              {rec.map((r, j) => (
                <Text key={`r${j}`} style={[styles.tag, { color: themeText(RECOVERY_GREEN) }]} numberOfLines={1}>
                  {r.done ? "✓" : "🌿"} {r.label}
                </Text>
              ))}
              {/* What the client logged, one tap away (GRIZZ, 2026-10-29). */}
              {!client && logged?.[date] && !mark?.live && (
                <Text style={[styles.tag, { color: themeText("#22C55E") }]} numberOfLines={1}>
                  Workout logged · tap to see
                </Text>
              )}
              {empty && <Text style={styles.rest}>{date < today ? "—" : "Rest"}</Text>}
            </View>
          </Pressable>
          {date === selected && belowDay?.(date)}
          </React.Fragment>
        );
      })}
    </View>
  );
}

const styles = themedStyles({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 },
  arrow: { color: BRAND_GOLD, fontSize: 30, fontWeight: "700", paddingHorizontal: 10 },
  week: { color: "#fff", fontSize: 17, fontWeight: "800" },
  weekDates: { color: "#94A3B8", fontSize: 12, marginTop: 1 },
  day: {
    flexDirection: "row",
    gap: 12,
    backgroundColor: "#0F172A",
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginBottom: 6,
    borderWidth: 1,
    borderColor: "#1E293B",
    minHeight: 58,
  },
  trainingDay: { backgroundColor: "#211C0D", borderColor: "#5C4D1A" },
  deloadDay: { backgroundColor: "#0F1E33", borderColor: "#1E40AF" },
  today: { borderColor: "#22C55E", borderWidth: 2 },
  selected: { borderColor: BRAND_GOLD, borderWidth: 2 },
  past: { opacity: 0.55 },
  dateCol: { width: 38, alignItems: "center" },
  weekday: { color: "#94A3B8", fontSize: 12, fontWeight: "700" },
  dayNumber: { color: "#fff", fontSize: 20, fontWeight: "800" },
  todayText: { color: "#22C55E" },
  markRow: { flexDirection: "row", alignItems: "center", gap: 2, marginTop: 2 },
  markDot: { width: 9, height: 9, borderRadius: 5 },
  star: { fontSize: 9 },
  mainTitle: { color: BRAND_GOLD, fontSize: 15, fontWeight: "800" },
  parts: { color: "#E2E8F0", fontSize: 13, marginTop: 1 },
  addOns: { color: "#FCD34D", fontSize: 12, marginTop: 2 },
  moved: { fontSize: 12, fontWeight: "800" },
  tag: { fontSize: 13, fontWeight: "700" },
  rest: { color: "#64748B", fontSize: 14, marginTop: 8 },
  emptyWeek: { color: "#CBD5E1", fontSize: 15, textAlign: "center", paddingVertical: 18 },
});
