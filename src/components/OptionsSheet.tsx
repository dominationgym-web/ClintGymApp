import React from "react";
import { Text } from "react-native";
import BottomSheet from "@/components/BottomSheet";
import Pressable from "@/components/Pressable";
import { BRAND_GOLD } from "@/lib/brand";
import { themedStyles } from "@/lib/theme";
import SafeBottom from "@/components/SafeBottom";

export type SheetOption = {
  label: string;
  detail?: string;
  danger?: boolean;
  onPress: () => void;
};

// Hold something and its options pop up from the bottom (GRIZZ, 2026-11-14:
// "hold the program, then an option banner pops up to edit, move, remove",
// instead of hunting for the right button). Any number of options, which a
// plain Android alert can't do (it shows 3 buttons at most). Drag it down to
// close (BottomSheet).
export default function OptionsSheet({
  title,
  subtitle,
  options,
  more,
  onClose,
}: {
  // null hides the sheet.
  title: string | null;
  subtitle?: string;
  options: SheetOption[];
  /** A link under the options that keeps the sheet open, e.g. "Show older ones". */
  more?: { label: string; onPress: () => void };
  onClose: () => void;
}) {
  return (
    <BottomSheet visible={title !== null} onClose={onClose}>
      <Text style={styles.title}>{title}</Text>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      {options.map((o) => (
        <Pressable
          key={o.label}
          style={styles.option}
          onPress={() => {
            onClose();
            o.onPress();
          }}
        >
          <Text style={[styles.optionText, o.danger && styles.danger]}>
            {o.label}
          </Text>
          {o.detail ? <Text style={styles.detail}>{o.detail}</Text> : null}
        </Pressable>
      ))}
      {more && (
        <Pressable style={styles.more} onPress={more.onPress}>
          <Text style={styles.moreText}>{more.label}</Text>
        </Pressable>
      )}
      <Pressable style={styles.cancel} onPress={onClose}>
        <Text style={styles.cancelText}>Cancel</Text>
      </Pressable>
      <SafeBottom />
    </BottomSheet>
  );
}

const styles = themedStyles({
  title: { color: "#fff", fontWeight: "900", fontSize: 18 },
  subtitle: { color: "#94A3B8", fontSize: 13, marginTop: 2 },
  option: {
    backgroundColor: "#1E293B",
    borderRadius: 10,
    paddingVertical: 13,
    paddingHorizontal: 14,
    marginTop: 10,
  },
  optionText: { color: BRAND_GOLD, fontWeight: "800", fontSize: 16 },
  danger: { color: "#F87171" },
  detail: { color: "#CBD5E1", fontSize: 12, marginTop: 2 },
  more: { paddingVertical: 12, alignItems: "center", marginTop: 4 },
  moreText: { color: BRAND_GOLD, fontWeight: "700", fontSize: 14 },
  cancel: { paddingVertical: 14, alignItems: "center", marginTop: 6 },
  cancelText: { color: "#CBD5E1", fontWeight: "700", fontSize: 15 },
});
