import { useSyncExternalStore } from "react";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { DEFAULT_LOCK_DELAY_MINUTES, newSalt, pinHash } from "@/lib/appLockRules";

// App lock (GRIZZ, 2026-11-10). Saved on this phone or laptop only, one lock
// per person, and kept through Log out so it is set up once (GRIZZ,
// 2026-12-31). Someone else signing in on the same phone has their own lock.
// A forgotten PIN is fixed from the lock screen: that clears the lock, logs
// out, and they sign in with the password. The PIN is kept as a salted hash.

export type AppLockSettings = {
  enabled: boolean;
  salt: string;
  hash: string;
  biometrics: boolean;
  delayMinutes: number;
};

/** Everyone who has used this phone: their lock, and whether they've been asked about it. */
type Saved = Record<string, { lock?: AppLockSettings; suggested?: boolean }>;

const STORAGE_KEY = "app-locks";
// Before 2026-12-31 there was one lock per phone, wiped on Log out. It belongs
// to whoever is signed in when the app updates.
const OLD_LOCK_KEY = "app-lock";
const OLD_SUGGESTED_KEY = "app-lock-suggested";

const OFF: AppLockSettings = { enabled: false, salt: "", hash: "", biometrics: false, delayMinutes: DEFAULT_LOCK_DELAY_MINUTES };

let saved: Saved = {};
let old: { lock: AppLockSettings; suggested: boolean } | null = null;
let userId: string | null = null;
let settings: AppLockSettings = OFF;
let locked = true;
let ready = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

function parse(raw: string | null): AppLockSettings {
  if (!raw) return OFF;
  try {
    const v = JSON.parse(raw) as Partial<AppLockSettings> | null;
    if (!v?.enabled || !v.salt || !v.hash) return OFF;
    return {
      enabled: true,
      salt: String(v.salt),
      hash: String(v.hash),
      biometrics: !!v.biometrics,
      delayMinutes: typeof v.delayMinutes === "number" ? v.delayMinutes : DEFAULT_LOCK_DELAY_MINUTES,
    };
  } catch {
    return OFF;
  }
}

function parseSaved(raw: string | null): Saved {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as Saved | null;
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

function readIn(raw: string | null, oldLock: string | null, oldSuggested: string | null) {
  saved = parseSaved(raw);
  old = oldLock != null || oldSuggested != null ? { lock: parse(oldLock), suggested: oldSuggested != null } : null;
  ready = true;
  pointAtCurrentPerson();
}

/** Points the lock at whoever is signed in. */
function pointAtCurrentPerson() {
  if (ready && userId && old) {
    if (!saved[userId]) {
      saved = { ...saved, [userId]: { lock: old.lock.enabled ? old.lock : undefined, suggested: old.suggested } };
    }
    old = null;
    store().then((ok) => {
      if (ok) AsyncStorage.multiRemove([OLD_LOCK_KEY, OLD_SUGGESTED_KEY]).catch(() => {});
    });
  }
  settings = (userId && saved[userId]?.lock) || OFF;
  notify();
}

async function store(): Promise<boolean> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    return true;
  } catch {
    return false; // Holds until the app closes.
  }
}

// The website reads it straight away, so the laptop never flashes a page before the lock.
if (Platform.OS === "web" && typeof localStorage !== "undefined") {
  try {
    readIn(localStorage.getItem(STORAGE_KEY), localStorage.getItem(OLD_LOCK_KEY), localStorage.getItem(OLD_SUGGESTED_KEY));
  } catch {
    // Private windows can refuse storage: no lock.
  }
}

export async function loadAppLock() {
  if (ready) return;
  try {
    const [raw, oldLock, oldSuggested] = await Promise.all([
      AsyncStorage.getItem(STORAGE_KEY),
      AsyncStorage.getItem(OLD_LOCK_KEY),
      AsyncStorage.getItem(OLD_SUGGESTED_KEY),
    ]);
    readIn(raw, oldLock, oldSuggested);
  } catch {
    readIn(null, null, null);
  }
}

/** Who is signed in (null after Log out). Called before any of their pages can show. */
export function setAppLockUser(id: string | null) {
  if (id === userId) return;
  userId = id;
  if (id) locked = true;
  pointAtCurrentPerson();
}

export function getAppLockUser(): string | null {
  return userId;
}

/** Locked until the PIN, the fingerprint / Face ID or the account password. */
export function setAppLocked(on: boolean) {
  locked = on;
  notify();
}

async function save(next: AppLockSettings) {
  settings = next;
  if (userId) saved = { ...saved, [userId]: { ...saved[userId], lock: next.enabled ? next : undefined } };
  notify();
  await store();
}

export function turnOnAppLock(pin: string, biometrics: boolean, delayMinutes = settings.delayMinutes) {
  const salt = newSalt();
  locked = false; // Turning it on doesn't lock you out straight away.
  return save({ enabled: true, salt, hash: pinHash(pin, salt), biometrics, delayMinutes });
}

export function changeAppLockPin(pin: string) {
  const salt = newSalt();
  return save({ ...settings, salt, hash: pinHash(pin, salt) });
}

export function setAppLockBiometrics(on: boolean) {
  return save({ ...settings, biometrics: on });
}

export function setAppLockDelay(minutes: number) {
  return save({ ...settings, delayMinutes: minutes });
}

export function turnOffAppLock() {
  return save(OFF);
}

export function checkAppLockPin(pin: string): boolean {
  return settings.enabled && pinHash(pin, settings.salt) === settings.hash;
}

export function getAppLock(): AppLockSettings {
  return settings;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useAppLock(): AppLockSettings {
  return useSyncExternalStore(subscribe, getAppLock, getAppLock);
}

export function useAppLocked(): boolean {
  return useSyncExternalStore(subscribe, () => locked, () => locked);
}

export function useAppLockReady(): boolean {
  return useSyncExternalStore(subscribe, () => ready, () => ready);
}

// Trainers get asked once on each phone (money and client details live there).
export function appLockSuggested(): boolean {
  return !ready || !userId || !!saved[userId]?.suggested;
}

export async function markAppLockSuggested() {
  if (!userId) return;
  saved = { ...saved, [userId]: { ...saved[userId], suggested: true } };
  await store();
}

/** Forgot the PIN, or the account was deleted: this person starts fresh on this phone. */
export async function forgetAppLock(id: string) {
  const { [id]: _gone, ...rest } = saved;
  saved = rest;
  pointAtCurrentPerson();
  await store();
}
