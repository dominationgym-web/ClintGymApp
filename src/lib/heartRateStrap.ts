// Live heart rate from a Bluetooth chest strap, arm band or a watch that
// broadcasts its heart rate (GRIZZ, 2026-11-25). They all speak the standard
// Bluetooth Heart Rate service (0x180D), so one connection works for Polar,
// Garmin, Wahoo, Coospo, and Garmin / Polar / Coros / Suunto / Amazfit watches
// with heart rate broadcast turned on. Apple Watch can't broadcast: that needs
// a watch app of its own, still to come.
//
// This needs native Bluetooth code, so it only works in an app built after it
// was added, never in Expo Go, an older build or the website. The library is
// loaded lazily and any failure means "not here", so older apps that get this
// as an instant update show a "comes with the next app update" note instead.
import { PermissionsAndroid, Platform } from "react-native";
import { isRunningInExpoGo } from "expo";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { parseHeartRateBase64 } from "@/lib/heartRateMeasurement";

type BlePlx = typeof import("react-native-ble-plx");
type Manager = InstanceType<BlePlx["BleManager"]>;

export const HR_SERVICE = "0000180d-0000-1000-8000-00805f9b34fb";
export const HR_MEASUREMENT = "00002a37-0000-1000-8000-00805f9b34fb";
const LAST_DEVICE_KEY = "hr-strap-last";

let manager: Manager | null | undefined;

function loadManager(): Manager | null {
  if (manager !== undefined) return manager;
  // Screenshot and video harnesses hand in a pretend strap here.
  const pretend = (globalThis as { __pretendHeartRateManager?: Manager }).__pretendHeartRateManager;
  if (pretend) return (manager = pretend);
  manager = null;
  if (Platform.OS === "web" || isRunningInExpoGo()) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ble = require("react-native-ble-plx") as BlePlx;
    manager = new ble.BleManager();
  } catch {
    manager = null;
  }
  return manager;
}

/** True when this app can talk to a strap (a new enough build on a phone). */
export function strapSupported(): boolean {
  return loadManager() != null;
}

/** Android 10 and 11 only find Bluetooth monitors with exact location. */
function needsExactLocation(): boolean {
  const version = Number(Platform.Version);
  return Platform.OS === "android" && (version === 29 || version === 30);
}

async function askPermission(): Promise<boolean> {
  if (Platform.OS !== "android") return true;
  const version = typeof Platform.Version === "number" ? Platform.Version : Number(Platform.Version);
  try {
    if (version >= 31) {
      const got = await PermissionsAndroid.requestMultiple([
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
      ]);
      return Object.values(got).every((v) => v === PermissionsAndroid.RESULTS.GRANTED);
    }
    // Before Android 12 a Bluetooth search counts as location: approximate is
    // enough up to Android 9, Android 10 and 11 want exact location. Store
    // builds leave exact location out (Google Play's rule from 27 Jan 2027).
    const { ACCESS_FINE_LOCATION, ACCESS_COARSE_LOCATION } = PermissionsAndroid.PERMISSIONS;
    const got = await PermissionsAndroid.request(needsExactLocation() ? ACCESS_FINE_LOCATION : ACCESS_COARSE_LOCATION);
    return got === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

export type FoundStrap = { id: string; name: string };
export type ScanProblem = "not_here" | "permission" | "old_android" | "bluetooth_off" | "failed";

/**
 * Looks for heart rate straps and watches nearby. Calls onFound for each one
 * (once per device) and returns a stop function.
 */
export async function scanForStraps(onFound: (s: FoundStrap) => void, onProblem: (p: ScanProblem) => void): Promise<() => void> {
  const m = loadManager();
  const none = () => undefined;
  if (!m) {
    onProblem("not_here");
    return none;
  }
  if (!(await askPermission())) {
    onProblem(needsExactLocation() ? "old_android" : "permission");
    return none;
  }
  const state = await m.state().catch(() => "Unknown");
  if (state === "PoweredOff") {
    onProblem("bluetooth_off");
    return none;
  }
  const seen = new Set<string>();
  try {
    await m.startDeviceScan([HR_SERVICE], null, async (error, device) => {
      if (error) {
        onProblem(String(error.message ?? "").toLowerCase().includes("powered off") ? "bluetooth_off" : "failed");
        return;
      }
      if (!device || seen.has(device.id)) return;
      seen.add(device.id);
      onFound({ id: device.id, name: device.localName || device.name || "Heart rate monitor" });
    });
  } catch {
    onProblem("failed");
    return none;
  }
  return () => {
    m.stopDeviceScan().catch(() => undefined);
  };
}

export type StrapConnection = { disconnect: () => void };

// The monitor connected right now, whichever part of the app connected it, and
// anyone else who wants its readings (a fitness test while the ❤️ HR speedometer
// has it): a second connection would cut off the first.
let connected: FoundStrap | null = null;
const listeners = new Set<(bpm: number) => void>();

export function connectedStrap(): FoundStrap | null {
  return connected;
}

/** Every reading from whichever monitor is connected. Returns a stop function. */
export function onHeartRateReading(fn: (bpm: number) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/**
 * Connects and calls onHeartRate with each reading (about once a second).
 * onLost is called once if the strap drops out (out of range, battery, taken
 * off) or stops its heart rate feed. onBlank is called when the monitor answers
 * but has no heart rate in it (it can't feel a pulse).
 */
export async function connectStrap(
  strap: FoundStrap,
  onHeartRate: (bpm: number) => void,
  onLost: () => void,
  onBlank?: () => void,
): Promise<StrapConnection | null> {
  const m = loadManager();
  if (!m) return null;
  try {
    await m.stopDeviceScan().catch(() => undefined);
    // A connection left over from last time would make this one fail.
    if (await m.isDeviceConnected(strap.id).catch(() => false)) await m.cancelDeviceConnection(strap.id).catch(() => undefined);
    const device = await m.connectToDevice(strap.id, { timeout: 15000 });
    await device.discoverAllServicesAndCharacteristics();
    let ended = false;
    // Dropping out ends the feed as well, so both can report it: tell once.
    const dropped = () => {
      if (ended) return;
      ended = true;
      if (connected === strap) connected = null;
      onLost();
    };
    const lost = m.onDeviceDisconnected(strap.id, dropped);
    const sub = device.monitorCharacteristicForService(HR_SERVICE, HR_MEASUREMENT, (error, ch) => {
      if (error) return dropped();
      if (ended) return;
      const bpm = parseHeartRateBase64(ch?.value);
      if (bpm != null) {
        onHeartRate(bpm);
        listeners.forEach((l) => l(bpm));
      } else onBlank?.();
    });
    connected = strap;
    AsyncStorage.setItem(LAST_DEVICE_KEY, JSON.stringify(strap)).catch(() => undefined);
    return {
      disconnect: () => {
        ended = true;
        if (connected === strap) connected = null;
        sub.remove();
        lost.remove();
        m.cancelDeviceConnection(strap.id).catch(() => undefined);
      },
    };
  } catch {
    // Don't leave it half connected, or the next try fails too.
    m.cancelDeviceConnection(strap.id).catch(() => undefined);
    return null;
  }
}

/** The strap or watch used last time, so it can be connected in one tap. */
export async function lastStrap(): Promise<FoundStrap | null> {
  try {
    const raw = await AsyncStorage.getItem(LAST_DEVICE_KEY);
    const s = raw ? (JSON.parse(raw) as FoundStrap) : null;
    return s?.id ? s : null;
  } catch {
    return null;
  }
}
