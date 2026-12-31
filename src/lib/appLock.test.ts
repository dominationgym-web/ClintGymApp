import { beforeEach, describe, expect, it, vi } from "vitest";

const phone = new Map<string, string>();
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (k: string) => phone.get(k) ?? null,
    setItem: async (k: string, v: string) => void phone.set(k, v),
    multiRemove: async (ks: string[]) => ks.forEach((k) => phone.delete(k)),
  },
}));

// A fresh copy of the module is the app being closed and opened again.
async function openApp(userId: string | null) {
  vi.resetModules();
  const app = await import("./appLock");
  app.setAppLockUser(userId);
  await app.loadAppLock();
  return app;
}

beforeEach(() => phone.clear());

describe("app lock is set up once", () => {
  it("keeps the PIN, fingerprint and 'already asked' through log out and log in", async () => {
    const app = await openApp("ann");
    expect(app.appLockSuggested()).toBe(false);
    await app.turnOnAppLock("2580", true, 15);
    await app.markAppLockSuggested();

    app.setAppLockUser(null);
    expect(app.getAppLock().enabled).toBe(false);
    app.setAppLockUser("ann");
    expect(app.getAppLock()).toMatchObject({ enabled: true, biometrics: true, delayMinutes: 15 });
    expect(app.checkAppLockPin("2580")).toBe(true);
    expect(app.appLockSuggested()).toBe(true);

    const again = await openApp("ann");
    expect(again.checkAppLockPin("2580")).toBe(true);
    expect(again.appLockSuggested()).toBe(true);
  });

  it("doesn't put the next person on the phone behind someone else's PIN", async () => {
    const app = await openApp("ann");
    await app.turnOnAppLock("2580", false);
    app.setAppLockUser(null);
    app.setAppLockUser("ben");
    expect(app.getAppLock().enabled).toBe(false);
    expect(app.appLockSuggested()).toBe(false);
    await app.turnOnAppLock("8042", false);
    app.setAppLockUser("ann");
    expect(app.checkAppLockPin("2580")).toBe(true);
    expect(app.checkAppLockPin("8042")).toBe(false);
  });

  it("clears only the person who forgot their PIN", async () => {
    const app = await openApp("ben");
    await app.turnOnAppLock("8042", false);
    app.setAppLockUser("ann");
    await app.turnOnAppLock("2580", false);
    app.setAppLockUser(null);
    await app.forgetAppLock("ann");
    const again = await openApp("ann");
    expect(again.getAppLock().enabled).toBe(false);
    again.setAppLockUser("ben");
    expect(again.checkAppLockPin("8042")).toBe(true);
  });

  it("carries over a lock set before this change", async () => {
    const before = await openApp("ann");
    await before.turnOnAppLock("2580", true);
    const lock = JSON.stringify(before.getAppLock());
    phone.clear();
    phone.set("app-lock", lock);
    phone.set("app-lock-suggested", "1");

    const app = await openApp("ann");
    expect(app.checkAppLockPin("2580")).toBe(true);
    expect(app.appLockSuggested()).toBe(true);
    await vi.waitFor(() => expect([...phone.keys()]).toEqual(["app-locks"]));
    app.setAppLockUser("ben");
    expect(app.getAppLock().enabled).toBe(false);
  });
});
