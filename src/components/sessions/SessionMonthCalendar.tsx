import React from "react";
import { Text, View } from "react-native";
import Pressable from "@/components/Pressable";
import { BRAND_GOLD } from "@/lib/brand";
import { KIND_STYLE, dayKey, monthGrid, monthLabel, sessionKind, shiftMonth } from "@/lib/liveSessions";
import type { LiveSession } from "@/types/database";
import { themeBg, themedStyles } from "@/lib/theme";
import { holidayOn, type Holiday } from "@/lib/holidays";

const HEAD = ["M", "T", "W", "T", "F", "S", "S"];

// A month of in-person sessions (0168): one coloured dot per session on its
// day (red late, green in time, gold done ...). Tap a day to see it.
export default function SessionMonthCalendar({
  month,
  onMonth,
  sessions,
  selected,
  onSelect,
  holidays = [],
  offDays,
}: {
  month: string;
  onMonth: (month: string) => void;
  sessions: LiveSession[];
  selected: string | null;
  onSelect: (day: string) => void;
  /** The coach's holidays (0205): those days are blue with a 🌴. */
  holidays?: Pick<Holiday, "holiday_from" | "holiday_until">[];
  /** Days the coach cancelled every session: blue like a holiday. */
  offDays?: Set<string>;
}) {
  const now = new Date();
  const today = dayKey(now);
  const byDay = new Map<string, LiveSession[]>();
  for (const s of sessions) {
    if (s.status === "removed") continue;
    const k = dayKey(s.starts_at);
    byDay.set(k, [...(byDay.get(k) ?? []), s]);
  }

  return (
    <View>
      <View style={styles.header}>
        <Pressable onPress={() => onMonth(shiftMonth(month, -1))} hitSlop={12} style={styles.arrow}>
          <Text style={styles.arrowText}>‹</Text>
        </Pressable>
        <Text style={styles.title}>{monthLabel(month)}</Text>
        <Pressable onPress={() => onMonth(shiftMonth(month, 1))} hitSlop={12} style={styles.arrow}>
          <Text style={styles.arrowText}>›</Text>
        </Pressable>
      </View>
      <View style={styles.row}>
        {HEAD.map((h, i) => (
          <Text key={i} style={styles.head}>
            {h}
          </Text>
        ))}
      </View>
      {monthGrid(month).map((week, wi) => (
        <View key={wi} style={styles.row}>
          {week.map((day, di) => {
            if (!day) return <View key={di} style={styles.cell} />;
            const list = (byDay.get(day) ?? []).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
            return (
              <Pressable
                key={di}
                style={[styles.cell, styles.day, (holidayOn(holidays, day) || offDays?.has(day)) && styles.holiday, day === today && styles.today, day === selected && styles.selected]}
                onPress={() => onSelect(day)}
              >
                <Text style={[styles.num, day === selected && styles.numSelected]}>{Number(day.slice(8))}</Text>
                {holidayOn(holidays, day) && !list.length ? <Text style={styles.palm}>🌴</Text> : null}
                <View style={styles.dots}>
                  {list.slice(0, 4).map((s) => (
                    <View key={s.id} style={[styles.dot, { backgroundColor: themeBg(KIND_STYLE[sessionKind(s, now)].colour) }]} />
                  ))}
                </View>
                {list.length > 4 ? <Text style={styles.more}>+{list.length - 4}</Text> : null}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = themedStyles({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 },
  arrow: { paddingHorizontal: 14, paddingVertical: 4 },
  arrowText: { color: BRAND_GOLD, fontSize: 28, fontWeight: "700" },
  title: { color: "#fff", fontSize: 18, fontWeight: "700" },
  row: { flexDirection: "row" },
  head: { flex: 1, textAlign: "center", color: "#64748B", fontSize: 12, fontWeight: "700", marginBottom: 4 },
  cell: { flex: 1, aspectRatio: 1, margin: 2 },
  day: { backgroundColor: "#1E293B", borderRadius: 8, alignItems: "center", paddingTop: 4, borderWidth: 1, borderColor: "#1E293B" },
  today: { borderColor: "#64748B" },
  holiday: { backgroundColor: "#0C2A3D", borderColor: "#0369A1" },
  palm: { fontSize: 11, marginTop: 1 },
  selected: { borderColor: BRAND_GOLD, borderWidth: 2 },
  num: { color: "#CBD5E1", fontSize: 13, fontWeight: "600" },
  numSelected: { color: BRAND_GOLD },
  dots: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 2, marginTop: 3, paddingHorizontal: 2 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  more: { color: "#94A3B8", fontSize: 9 },
});
