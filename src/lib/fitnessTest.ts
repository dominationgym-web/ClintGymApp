// Fitness tests timed live (GRIZZ, 2026-12-30): pick the machine and the time,
// push Start, and when the time is up the app asks for the distance within 30
// seconds. There's no pause on purpose: resting off the clock is what made
// tests logged by hand unfair to compare.
import { CARDIO_MACHINES, type CardioTest } from "@/lib/progress";

export const TEST_MINUTES = [10, 15, 20, 30] as const;
export const TEST_MACHINES = CARDIO_MACHINES;
/** Time to put the phone down and get on the machine. */
export const COUNT_IN_SECONDS = 10;
/** How long they have to put in the distance. */
export const ANSWER_SECONDS = 30;
/** A test left this long after it ended (app closed) is dropped. */
const FORGET_MS = 10 * 60 * 1000;

/** A test under way, kept on the phone so it survives the app closing. */
export type RunningTest = { clientId: string; machine: string; seconds: number; startsAt: number };

export type TestStage =
  | { stage: "count-in"; left: number }
  | { stage: "running"; left: number }
  | { stage: "answer"; left: number };

/** Where the test is at `now`. Worked out from the clock, so leaving the app never stops it. */
export function testStage(t: RunningTest, now: number): TestStage {
  const endsAt = t.startsAt + t.seconds * 1000;
  if (now < t.startsAt) return { stage: "count-in", left: Math.ceil((t.startsAt - now) / 1000) };
  if (now < endsAt) return { stage: "running", left: Math.ceil((endsAt - now) / 1000) };
  return { stage: "answer", left: Math.max(0, Math.ceil((endsAt + ANSWER_SECONDS * 1000 - now) / 1000)) };
}

/** A saved test read back from the phone, or null if it isn't this client's or is long over. */
export function readRunning(raw: string | null, clientId: string, now: number): RunningTest | null {
  if (!raw) return null;
  try {
    const t = JSON.parse(raw) as RunningTest;
    if (t.clientId !== clientId || !t.machine || !(t.seconds > 0) || !(t.startsAt > 0)) return null;
    return now < t.startsAt + t.seconds * 1000 + FORGET_MS ? t : null;
  } catch {
    return null;
  }
}

export type HrTotal = { sum: number; count: number; seconds: number; lastAt: number | null };
export const NO_HR: HrTotal = { sum: 0, count: 0, seconds: 0, lastAt: null };

/** Adds a reading taken during the test. Gaps over 5 seconds (monitor dropped out) don't count as covered. */
export function addReading(h: HrTotal, bpm: number, at: number): HrTotal {
  const gap = h.lastAt == null ? 0 : (at - h.lastAt) / 1000;
  return { sum: h.sum + bpm, count: h.count + 1, seconds: h.seconds + (gap > 0 && gap <= 5 ? gap : 0), lastAt: at };
}

/** The average, or null when the monitor missed more than a fifth of the test. */
export function averageHr(h: HrTotal, testSeconds: number): number | null {
  return h.count && h.seconds >= testSeconds * 0.8 ? Math.round(h.sum / h.count) : null;
}

/** Looks like kilometres typed as metres, or a slip. Null when it looks right. */
export function oddDistance(metres: number, seconds: number): string | null {
  const speed = metres / seconds;
  if (speed >= 0.4 && speed <= 20) return null;
  return `You typed ${metres} metres in ${Math.round(seconds / 60)} minutes. The distance must be in metres: 7.5 km is 7500.`;
}

/** This result against the earlier ones for the same machine and time, in words. */
export function againstBefore(now: number, unit: "m" | "cal", before: Pick<CardioTest, "test_date" | "distance_m" | "calories">[]): string {
  const values = before
    .map((t) => ({ date: t.test_date, v: Number((unit === "m" ? t.distance_m : t.calories) ?? 0) }))
    .filter((t) => t.v > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (!values.length) return "Your first one. Next time you'll see how you compare.";
  const last = values[values.length - 1].v;
  const diff = Math.round((now - last) * 10) / 10;
  const change = diff === 0 ? "The same as last time." : `${Math.abs(diff)} ${unit} ${diff > 0 ? "more" : "less"} than last time.`;
  return now > Math.max(...values.map((t) => t.v)) ? `🏆 New best! ${change}` : change;
}
