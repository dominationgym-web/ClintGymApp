import { describe, expect, it } from "vitest";
import { noReadingHelp } from "@/lib/watchBroadcast";

describe("connected but no heart rate", () => {
  it("sends a WHOOP to its Broadcast Heart Rate switch", () => {
    expect(noReadingHelp("WHOOP 4A0123", false)).toContain("Broadcast Heart Rate off, then on");
  });
  it("says it can't feel a pulse when the monitor answers without one", () => {
    expect(noReadingHelp("WHOOP 4A0123", true)).toContain("can't feel a pulse");
  });
  it("covers watches and straps for anything else", () => {
    const help = noReadingHelp("Polar H10", false);
    expect(help).toContain("Watch:");
    expect(help).toContain("Strap or arm band:");
  });
});
