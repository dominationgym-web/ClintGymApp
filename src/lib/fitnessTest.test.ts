import { describe, expect, it } from "vitest";
import { NO_HR, addReading, againstBefore, averageHr, oddDistance, readRunning, testStage, type RunningTest } from "@/lib/fitnessTest";

const T: RunningTest = { clientId: "c", machine: "SkiErg", seconds: 600, startsAt: 1_000_000 };
const at = (s: number) => T.startsAt + s * 1000;

describe("testStage", () => {
  it("counts in, runs, then gives 30 seconds for the distance", () => {
    expect(testStage(T, at(-10))).toEqual({ stage: "count-in", left: 10 });
    expect(testStage(T, at(0))).toEqual({ stage: "running", left: 600 });
    expect(testStage(T, at(599.5))).toEqual({ stage: "running", left: 1 });
    expect(testStage(T, at(600))).toEqual({ stage: "answer", left: 30 });
    expect(testStage(T, at(629.5))).toEqual({ stage: "answer", left: 1 });
    expect(testStage(T, at(700))).toEqual({ stage: "answer", left: 0 });
  });
});

describe("readRunning", () => {
  const raw = JSON.stringify(T);
  it("comes back to a test under way", () => expect(readRunning(raw, "c", at(300))).toEqual(T));
  it("never shows another client's test", () => expect(readRunning(raw, "d", at(300))).toBeNull());
  it("drops one that's long over, or unreadable", () => {
    expect(readRunning(raw, "c", at(600 + 601))).toBeNull();
    expect(readRunning("nope", "c", at(1))).toBeNull();
    expect(readRunning(null, "c", at(1))).toBeNull();
  });
});

describe("average heart rate", () => {
  const readings = (from: number, to: number) => {
    let h = NO_HR;
    for (let s = from; s <= to; s++) h = addReading(h, s % 2 ? 140 : 150, at(s));
    return h;
  };
  it("averages the test", () => expect(averageHr(readings(0, 600), 600)).toBe(145));
  it("isn't given when the monitor missed too much", () => {
    expect(averageHr(readings(300, 600), 600)).toBeNull();
    expect(averageHr(NO_HR, 600)).toBeNull();
    expect(averageHr(addReading(readings(0, 100), 140, at(600)), 600)).toBeNull();
  });
});

describe("the distance", () => {
  it("asks about kilometres typed as metres", () => {
    expect(oddDistance(7.5, 1800)).toContain("7500");
    expect(oddDistance(7006, 1800)).toBeNull();
    expect(oddDistance(70060, 1800)).toContain("70060");
  });
  it("compares with last time and the best", () => {
    const t = (test_date: string, distance_m: number) => ({ test_date, distance_m, calories: null });
    expect(againstBefore(7000, "m", [])).toContain("first");
    expect(againstBefore(7000, "m", [t("2026-12-01", 6800), t("2026-11-01", 6500)])).toBe("🏆 New best! 200 m more than last time.");
    expect(againstBefore(6900, "m", [t("2026-12-01", 6800), t("2026-11-01", 7100)])).toBe("100 m more than last time.");
    expect(againstBefore(6700, "m", [t("2026-12-01", 6800)])).toBe("100 m less than last time.");
  });
});
