import React, { useState } from "react";
import { Text, View } from "react-native";
import Pressable from "@/components/Pressable";
import { catchUpDeadline, catchUpDue, clockLabel, dayLabel } from "@/lib/liveSessions";
import type { LiveSession } from "@/types/database";
import { themedStyles } from "@/lib/theme";

// The client's own catch-up count at the top of My sessions, so they can see
// their coach knows about every one (GRIZZ 2026-11-30: "mention how many
// catchups a client has. So he's aware and can see that the trainer is aware
// of his catchups"). Same list as the trainer's Catch-ups to book.
// Tap the heading to see which sessions (no scrolling, GRIZZ).
export default function ClientCatchUpsCard({ owed, booked }: { owed: LiveSession[]; booked: LiveSession[] }) {
  const [open, setOpen] = useState(false);
  if (!owed.length && !booked.length) return null;
  const now = new Date();
  const n = owed.length;
  const sorted = [...owed].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const shown = sorted.slice(0, 4);
  const title = n
    ? `🔁 ${n} catch-up${n === 1 ? "" : "s"} owed to you`
    : `🔁 ${booked.length} catch-up${booked.length === 1 ? "" : "s"} booked`;
  const due = (s: LiveSession) => dayLabel(`${catchUpDeadline(s)}T12:00:00`);

  return (
    <Pressable style={styles.card} onPress={() => setOpen((o) => !o)} accessibilityRole="button">
      <View style={styles.head}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.chevron}>{open ? "▲" : "▼"}</Text>
      </View>
      <Text style={styles.body}>
        {n
          ? `Your coach knows about ${n === 1 ? "it" : "them"} and will book ${n === 1 ? "it" : "them"} with you. Catch-ups are free.`
          : `Your coach has booked ${booked.length === 1 ? "it" : "them"}. Catch-ups are free.`}
      </Text>
      {n && booked.length ? (
        <Text style={styles.body}>Already booked: {booked.length}</Text>
      ) : null}
      {open ? (
        <View style={styles.list}>
          {shown.map((s) => (
            <Text key={s.id} style={styles.line}>
              • For {dayLabel(s.starts_at)} {clockLabel(s.starts_at)}
              {catchUpDue(s, now) === "late" ? " · your coach is moving it to next month or crediting it" : ` · by ${due(s)}`}
            </Text>
          ))}
          {sorted.length > shown.length ? <Text style={styles.line}>• and {sorted.length - shown.length} more</Text> : null}
          {booked.slice(0, 3).map((s) => (
            <Text key={s.id} style={styles.line}>
              ✓ Booked {dayLabel(s.starts_at)} {clockLabel(s.starts_at)}
            </Text>
          ))}
        </View>
      ) : (
        <Text style={styles.tap}>Tap to see which sessions</Text>
      )}
    </Pressable>
  );
}

const styles = themedStyles({
  card: { backgroundColor: "#3B2F0B", borderRadius: 10, padding: 12, marginTop: 8, marginBottom: 4, borderLeftWidth: 4, borderLeftColor: "#FACC15" },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { color: "#FDE68A", fontSize: 16, fontWeight: "800", flex: 1 },
  chevron: { color: "#FDE68A", fontSize: 12, marginLeft: 8 },
  body: { color: "#FDE68A", fontSize: 13, lineHeight: 19, marginTop: 4 },
  list: { marginTop: 6 },
  line: { color: "#FEF3C7", fontSize: 13, lineHeight: 20 },
  tap: { color: "#FACC15", fontSize: 12, marginTop: 6, fontWeight: "600" },
});
