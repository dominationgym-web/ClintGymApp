import { describe, expect, it } from "vitest";
import {
  catchUpAfterBackMessage,
  agreementCurrent,
  awayLabel,
  canStartLive,
  isAway,
  catchUpDeadline,
  catchUpDue,
  autoCharge,
  cancelPreview,
  fillAgreement,
  AGREEMENT_TEMPLATE,
  DEFAULT_CONTRACT,
  buildAgreement,
  contractChoices,
  sameContract,
  invoiceText,
  invoicePeople,
  monthGrid,
  noticeText,
  regularLabel,
  sessionKind,
  shiftMonth,
  slotTimes,
  openSlots,
  jointLines,
  withoutReplaced,
  outLabel,
  jointName,
  cleanTime,
  feeText,
  jointNote,
  groupFees,
  toggleRegular,
} from "./liveSessions";
import type { InvoiceLine, SessionInvoice } from "@/types/database";

const at = "2026-11-04T06:00:00";

describe("cancellations", () => {
  it("credits a 24h-rule cancellation with a day's notice and charges a later one", () => {
    expect(autoCharge("24h", "client", at, "2026-11-03T05:00:00")).toBe("credit");
    expect(autoCharge("24h", "client", at, "2026-11-03T06:00:00")).toBe("credit");
    expect(autoCharge("24h", "client", at, "2026-11-03T20:00:00")).toBe("charge");
    expect(autoCharge("12h", "client", at, "2026-11-03T17:00:00")).toBe("credit");
    expect(autoCharge("12h", "client", at, "2026-11-03T20:00:00")).toBe("charge");
  });

  it("leaves it to the trainer, and always credits the trainer's own cancellation", () => {
    expect(autoCharge("trainer", "client", at, "2026-11-04T05:00:00")).toBeNull();
    expect(autoCharge("24h", "trainer", at, "2026-11-04T05:30:00")).toBe("credit");
  });

  it("tells the client before they cancel", () => {
    expect(cancelPreview("24h", at, new Date("2026-11-03T20:00:00"))).toEqual({
      charged: true,
      text: "That's only 10 hours' notice. Your agreement asks for 24 hours, so this session will still be charged.",
    });
    expect(cancelPreview("24h", at, new Date("2026-11-01T06:00:00")).charged).toBe(false);
    expect(cancelPreview("trainer", at, new Date("2026-11-03T06:00:00")).charged).toBeNull();
  });

  it("words the notice", () => {
    expect(noticeText(0.5)).toBe("30 minutes' notice");
    expect(noticeText(1)).toBe("1 hour's notice");
    expect(noticeText(30)).toBe("30 hours' notice");
    expect(noticeText(72)).toBe("3 days' notice");
    expect(noticeText(-2)).toBe("no notice");
  });
});

describe("sessionKind", () => {
  const base = { starts_at: "2026-11-04T06:00:00", minutes: 60, charge: null, cancelled_by: null } as const;
  const now = new Date("2026-11-04T08:00:00");
  it("matches the database", () => {
    expect(sessionKind({ ...base, status: "booked" }, now)).toBe("unconfirmed");
    expect(sessionKind({ ...base, status: "booked" }, new Date("2026-11-04T06:30:00"))).toBe("booked");
    expect(sessionKind({ ...base, status: "done" }, now)).toBe("done");
    expect(sessionKind({ ...base, status: "no_show", charge: "charge" }, now)).toBe("no_show");
    expect(sessionKind({ ...base, status: "cancelled", cancelled_by: "client", charge: "charge" }, now)).toBe("late");
    expect(sessionKind({ ...base, status: "cancelled", cancelled_by: "client", charge: "credit" }, now)).toBe("notice");
    expect(sessionKind({ ...base, status: "cancelled", cancelled_by: "client" }, now)).toBe("decide");
    expect(sessionKind({ ...base, status: "cancelled", cancelled_by: "trainer", charge: "credit" }, now)).toBe("trainer");
  });
});

describe("calendar helpers", () => {
  it("lays out November 2026 Monday first", () => {
    const weeks = monthGrid("2026-11-01");
    expect(weeks[0]).toEqual([null, null, null, null, null, null, "2026-11-01"]);
    expect(weeks[weeks.length - 1][0]).toBe("2026-11-30");
    expect(weeks.every((w) => w.length === 7)).toBe(true);
  });

  it("moves months across the year end", () => {
    expect(shiftMonth("2026-12-01", 1)).toBe("2027-01-01");
    expect(shiftMonth("2026-01-01", -1)).toBe("2025-12-01");
  });

  it("names regular times", () => {
    const r = toggleRegular(toggleRegular(toggleRegular([], 5, "06:00"), 1, "06:00"), 3, "06:00");
    expect(regularLabel(r)).toBe("Mon, Wed and Fri at 06:00");
    expect(regularLabel(toggleRegular(r, 3, "06:00"))).toBe("Mon and Fri at 06:00");
    expect(regularLabel([{ weekday: 2, time: "17:30" }, { weekday: 1, time: "06:00" }])).toBe("Mon 06:00, Tue 17:30");
    expect(regularLabel([])).toBe("No regular times");
  });
});

describe("agreement", () => {
  const terms = { coach: "GRIZZ", client: "Nancy", fee: "R400", policy: "24h" as const, billing: "advance" as const, minutes: 60, regular: [] };
  it("fills GRIZZ's agreement with the client's terms", () => {
    const text = fillAgreement(null, {
      ...terms,
      fee: "R750",
      minutes: 40,
      regular: [{ weekday: 5, time: "05:50" }, { weekday: 1, time: "05:50" }, { weekday: 3, time: "05:50" }],
      contact: "082 123 4567",
    });
    expect(text).toContain("all sessions are paid for in advance");
    expect(text).toContain("We have a 24 hour cancellation policy");
    expect(text).toContain("contact me on 082 123 4567.");
    expect(text).toContain("I accept the rate of R750 for a 40 min session.");
    expect(text).toContain("My confirmed slot is Monday, Wednesday and Friday at 05:50.");
  });

  it("uses the trainer's own text when they changed it", () => {
    expect(fillAgreement("{client} pays {fee}, {cancelHours}h", { ...terms, policy: "12h", regular: [] })).toBe("Nancy pays R400, 12h");
  });

  it("needs signing again when the terms change", () => {
    const plan = { fee: 400, per_week: 3, billing: "advance" as const, policy: "24h" as const };
    expect(agreementCurrent({ ...plan, fee: "400.00" as unknown as number }, plan)).toBe(true);
    expect(agreementCurrent({ ...plan, fee: 350 }, plan)).toBe(false);
    expect(agreementCurrent(null, plan)).toBe(false);
  });
});

describe("joint session invoice lines (0222)", () => {
  const line = (o: Partial<InvoiceLine>) => ({ at: "2026-11-06T06:30:00Z", kind: "done", role: "charge", amount: 500, fee: 500, ...o }) as InvoiceLine;
  it("says why each session costs what it does", () => {
    expect(jointNote(line({ joint: "together", with: "Sharde visagie" }), "ZAR")).toBe("with Sharde visagie");
    expect(jointNote(line({ joint: "alone", with: "Sharde visagie", amount: 750 }), "ZAR")).toBe("trained alone, Sharde visagie missed");
    expect(jointNote(line({ kind: "late", joint: "partner_alone", with: "Dave Campbell", amount: 250 }), "ZAR")).toBe("Dave Campbell trained alone: the balance");
    expect(jointNote(line({ joint: "catch_up", amount: 750 }), "ZAR")).toBe("catch-up, trained alone");
  });
  it("explains what an upfront invoice adds or gives back next month", () => {
    expect(jointNote(line({ role: "extra", joint: "alone", amount: 250, billed: 500 }), "ZAR")).toBe("trained alone, R250 on top of the R500 billed");
    expect(jointNote(line({ kind: "notice", role: "credit", joint: "partner_alone", with: "Dave", amount: -250, fee: 250, billed: 500 }), "ZAR")).toBe(
      "Dave trained alone, so you pay the R250 balance: the rest back"
    );
    expect(jointNote(line({ kind: "notice", role: "credit", amount: -500 }), "ZAR")).toBe("credit, paid last month");
  });
});

describe("invoiceText", () => {
  const inv = {
    month: "2026-10-01",
    billing: "arrears",
    currency: "ZAR",
    status: "sent",
    charged: 800,
    credited: 400,
    total: 400,
    lines: [
      { at: "2026-10-07T06:00:00", kind: "late", role: "charge", amount: 400, notice_hours: 10 },
      { at: "2026-10-05T06:00:00", kind: "done", role: "charge", amount: 400, notice_hours: null },
      { at: "2026-10-09T06:00:00", kind: "notice", role: "credit", amount: -400, notice_hours: 49 },
      { at: "2026-10-12T06:00:00", kind: "makeup", role: "charge", amount: 0, notice_hours: 30, catch_up_booked: false },
    ],
  } as unknown as SessionInvoice;

  it("says how many catch-ups are still owed, only when there are some", () => {
    expect(invoiceText(inv, "Nancy", "GRIZZ", { style: "whatsapp", catchUpsOwed: 2 }).split("\n")).toContain("*🔁 Catch-ups still owed: 2*");
    expect(invoiceText(inv, "Nancy", "GRIZZ", { style: "whatsapp" })).not.toContain("Catch-ups still owed");
  });

  it("lays out every session with its colour, the counts and the total for WhatsApp", () => {
    const rows = invoiceText(inv, "Nancy", "GRIZZ", { style: "whatsapp", payTo: [{ label: "Bank", value: "FNB" }] }).split("\n");
    expect(rows.slice(0, 3)).toEqual(["*INVOICE · October 2026*", "From: GRIZZ", "To: Nancy"]);
    expect(rows).toContain("✅ Mon 5 Oct, 06:00 · Trained · R400");
    expect(rows).toContain("🔴 Wed 7 Oct, 06:00 · Late cancellation · 10 hours' notice · R400");
    expect(rows).toContain("🟢 Fri 9 Oct, 06:00 · Cancelled in time · 2 days' notice (credit, paid last month) · -R400");
    expect(rows).toContain("🔁 Mon 12 Oct, 06:00 · Cancelled in time · catch-up instead · 30 hours' notice · catch-up to book · R0");
    expect(rows).toContain("1 trained · 1 late or no-show · 1 cancelled in time");
    expect(rows).toContain("*Total due: R400*");
    expect(rows).toContain("Bank: FNB");
    expect(rows).toContain("Reference: Nancy October 2026");
  });

  it("uses capitals instead of stars for email", () => {
    expect(invoiceText(inv, "Nancy", "GRIZZ", { style: "email" }).split("\n")[0]).toBe("INVOICE · OCTOBER 2026");
  });

  it("lists each person separately when one pays for both (GRIZZ: husband and wife, separate costings)", () => {
    const pair = {
      ...inv,
      charged: 1200,
      credited: 0,
      total: 1200,
      lines: [
        { at: "2026-10-05T06:00:00", kind: "done", role: "charge", amount: 500, who: "Mike Botha" },
        { at: "2026-10-05T06:00:00", kind: "done", role: "charge", amount: 500, who: "Sarah Botha" },
        { at: "2026-10-07T06:00:00", kind: "done", role: "charge", amount: 700, who: "Mike Botha" },
        { at: "2026-10-07T06:00:00", kind: "excused", role: "diary", amount: 0, who: "Sarah Botha" },
      ],
    } as unknown as SessionInvoice;
    const people = invoicePeople(pair.lines);
    expect(people.map((p) => [p.who, p.total, p.lines.length])).toEqual([
      ["Mike Botha", 1200, 2],
      ["Sarah Botha", 500, 2],
    ]);
    const rows = invoiceText(pair, "Mike Botha", "GRIZZ").split("\n");
    expect(rows).toContain("*Mike Botha · R1 200*");
    expect(rows).toContain("*Sarah Botha · R500*");
    expect(rows.indexOf("*Sarah Botha · R500*")).toBeGreaterThan(rows.indexOf("✅ Wed 7 Oct, 06:00 · Trained · R700"));
  });

  it("keeps one plain list for one person", () => {
    expect(invoicePeople(inv.lines)).toHaveLength(1);
    expect(invoicePeople(inv.lines)[0].who).toBeNull();
  });
});

describe("jointLines", () => {
  it("puts people booked at the same time on one line", () => {
    const at = "2026-11-02T03:50:00Z";
    const list = [
      { id: "c", starts_at: at, status: "booked", n: "Camilla" },
      { id: "j", starts_at: at, status: "booked", n: "Jade Smith" },
      { id: "q", starts_at: "2026-11-02T04:30:00Z", status: "booked", n: "Quraish Behari" },
      { id: "x", starts_at: at, status: "cancelled", n: "Sam" },
    ];
    const lines = jointLines(list);
    expect(lines.map((l) => [l.s.id, l.with.map((w) => w.id)])).toEqual([["c", ["j", "x"]], ["q", []]]);
    expect(lines.map((l) => jointName(l, (s) => s.n))).toEqual(["Camilla & Jade & Sam 👥", "Quraish Behari"]);
  });

  it("keeps a removed session off the joint line", () => {
    const at = "2026-11-02T03:50:00Z";
    const lines = jointLines([
      { id: "c", starts_at: at, status: "cancelled" },
      { id: "r", starts_at: at, status: "removed" },
      { id: "j", starts_at: at, status: "booked" },
    ]);
    expect(lines.map((l) => [l.s.id, l.with.map((w) => w.id)])).toEqual([["c", ["j"]], ["r", []]]);
  });

  // GRIZZ 2026-11-16: Daniel booked, cancelled, then booked as a catch-up in
  // away Steven's slot showed "Daniel, Daniel, Steven".
  it("leaves out a cancelled entry when the same person is booked again at that time", () => {
    const at = "2026-11-16T05:10:00Z";
    const list = [
      { id: "steven", starts_at: at, status: "cancelled", client_id: "s1", guest_name: null },
      { id: "dan1", starts_at: at, status: "cancelled", client_id: null, guest_name: "Daniel" },
      { id: "dan2", starts_at: at, status: "booked", client_id: null, guest_name: " daniel" },
    ];
    expect(withoutReplaced(list).map((s) => s.id)).toEqual(["steven", "dan2"]);
    expect(jointLines(list).map((l) => [l.s.id, l.with.map((w) => w.id)])).toEqual([["steven", ["dan2"]]]);
  });

  it("keeps a cancellation when that person isn't booked again at the same time", () => {
    const list = [
      { id: "a", starts_at: "2026-11-16T05:10:00Z", status: "cancelled", client_id: "c1" },
      { id: "b", starts_at: "2026-11-17T05:10:00Z", status: "booked", client_id: "c1" },
    ];
    expect(withoutReplaced(list).map((s) => s.id)).toEqual(["a", "b"]);
  });
});

describe("outLabel", () => {
  it("says briefly why someone is out of a slot", () => {
    expect(outLabel({ status: "cancelled", charge: "makeup", makeup_session_id: null })).toBe("cancelled, catch-up owed");
    expect(outLabel({ status: "cancelled", charge: "makeup", makeup_session_id: "x" })).toBe("cancelled, catch-up booked");
    expect(outLabel({ status: "no_show", charge: "charge" })).toBe("no-show, charged");
    expect(outLabel({ status: "cancelled", away_id: "a", note: "Away from 15 November until 21 November" })).toBe("away (15 Nov to 21 Nov)");
  });
});

describe("openSlots", () => {
  it("fills an empty morning from the first session time", () => {
    expect(openSlots("05:10", "07:30", 40)).toEqual(["05:10", "05:50", "06:30"]);
  });

  it("shows the gaps between bookings and skips a gap shorter than a session", () => {
    const booked = [
      { time: "05:10", minutes: 40 },
      { time: "07:10", minutes: 40 },
      { time: "09:10", minutes: 40 },
      { time: "10:00", minutes: 40 },
    ];
    expect(openSlots("05:10", "11:30", 40, booked)).toEqual(["05:50", "06:30", "07:50", "08:30", "10:40"]);
  });

  it("handles two people booked at the same time", () => {
    expect(openSlots("08:00", "10:00", 40, [{ time: "08:00", minutes: 40 }, { time: "08:00", minutes: 40 }])).toEqual(["08:40", "09:20"]);
  });
});

describe("slotTimes", () => {
  it("staggers by the session length from the first session (GRIZZ's 05:10 example)", () => {
    expect(slotTimes("05:10", "08:00", 40)).toEqual(["05:10", "05:50", "06:30", "07:10"]);
  });

  it("starts a new run straight after a booked session", () => {
    const times = slotTimes("09:00", "12:00", 40, [{ time: "10:00", minutes: 40 }]);
    expect(times).toEqual(["09:00", "10:40", "11:20"]);
  });

  it("reads times typed in different ways", () => {
    expect(cleanTime("5:10")).toBe("05:10");
    expect(cleanTime("05:10:00")).toBe("05:10");
    expect(cleanTime("5.10")).toBe("05:10");
    expect(cleanTime("25:00")).toBeNull();
  });
});

describe("special rate", () => {
  const pair = [
    { id: "a", came: true, fee: 500, soloFee: 700 },
    { id: "b", came: false, fee: 500, soloFee: 700 },
  ];
  it("charges the alone price to the one who came and the balance to the one who missed (GRIZZ 2026-11-18)", () => {
    expect(groupFees(pair)).toEqual({ a: 700, b: 300 });
    expect(groupFees(pair.map((p) => ({ ...p, soloFee: 750 })))).toEqual({ a: 750, b: 250 });
  });
  it("keeps normal shares when both came or nobody came", () => {
    expect(groupFees(pair.map((p) => ({ ...p, came: true })))).toEqual({ a: 500, b: 500 });
    expect(groupFees(pair.map((p) => ({ ...p, came: false })))).toEqual({ a: 500, b: 500 });
  });
  it("Jade and Camilla: R450 each together, R750 alone, R150 balance", () => {
    expect(
      groupFees([
        { id: "camilla", came: true, fee: 450, soloFee: 750 },
        { id: "jade", came: false, fee: 450, soloFee: null },
      ])
    ).toEqual({ camilla: 750, jade: 150 });
  });
  it("names the special rate in the agreement", () => {
    expect(feeText({ fee: 500, group_size: 2, group_total: 1000, solo_fee: 700 }, "ZAR")).toBe(
      "R500 (my share of R1 000 for 2 people, or R700 when I train alone)"
    );
  });
});

describe("catch-up deadline", () => {
  const missed = new Date(2026, 9, 14, 6, 0).toISOString(); // 14 Oct
  it("is the end of the missed session's month, or the moved-to day", () => {
    expect(catchUpDeadline({ starts_at: missed })).toBe("2026-10-31");
    expect(catchUpDeadline({ starts_at: missed, catchup_until: "2026-11-30" })).toBe("2026-11-30");
  });
  it("is late after the deadline and soon in its last three days", () => {
    expect(catchUpDue({ starts_at: missed }, new Date(2026, 9, 20))).toBe("ok");
    expect(catchUpDue({ starts_at: missed }, new Date(2026, 9, 28))).toBe("soon");
    expect(catchUpDue({ starts_at: missed }, new Date(2026, 10, 1))).toBe("late");
    expect(catchUpDue({ starts_at: missed, catchup_until: "2026-11-30" }, new Date(2026, 10, 1))).toBe("ok");
  });
});

describe("away (0184)", () => {
  it("is away only while cancelled with an away", () => {
    expect(isAway({ status: "cancelled" as const, away_id: "a1" })).toBe(true);
    expect(isAway({ status: "booked", away_id: "a1" })).toBe(false);
    expect(isAway({ status: "cancelled", away_id: null })).toBe(false);
  });
  it("labels the last day from the note", () => {
    expect(awayLabel({ note: "Away until 14 November" })).toBe("Away till 14 Nov");
    expect(awayLabel({ note: null })).toBe("Away");
    expect(awayLabel({ note: "Away from 9 November until 13 November" })).toBe("Away 9 Nov to 13 Nov");
  });
});

describe("canStartLive", () => {
  const now = new Date(2026, 10, 9, 9, 0);
  const at = (h: number, day = 9) => new Date(2026, 10, day, h, 0).toISOString();
  const base = { client_id: "c1" as string | null, status: "booked" as const, starts_at: at(10), away_id: null as string | null };
  it("an app client's session today, booked or done", () => {
    expect(canStartLive(base, now)).toBe(true);
    expect(canStartLive({ ...base, status: "done" as const, starts_at: at(6) }, now)).toBe(true);
  });
  it("not for diary names, other days, cancellations or away", () => {
    expect(canStartLive({ ...base, client_id: null }, now)).toBe(false);
    expect(canStartLive({ ...base, starts_at: at(10, 10) }, now)).toBe(false);
    expect(canStartLive({ ...base, status: "cancelled" as const }, now)).toBe(false);
    expect(canStartLive({ ...base, status: "cancelled" as const, away_id: "a1" }, now)).toBe(false);
  });
});

describe("fill-in contract", () => {
  it("the standard choices give GRIZZ's standard text", () => {
    expect(buildAgreement(DEFAULT_CONTRACT)).toBe(AGREEMENT_TEMPLATE);
    expect(AGREEMENT_TEMPLATE).toContain("1 calendar month's notice");
    expect(AGREEMENT_TEMPLATE).toContain("more than 2 weeks, a 50% deposit");
  });

  it("puts the picked numbers in and renumbers when a point is left out", () => {
    const t = buildAgreement({ ...DEFAULT_CONTRACT, notice: "2w", awayWeeks: 1, deposit: 30, off: ["cancel"], own: ["Bring a towel."] });
    expect(t).toContain("2. All trainers need to be given 2 weeks' notice");
    expect(t).not.toContain("cancellation policy");
    expect(t).toContain("more than 1 week, a 30% deposit");
    expect(t).toContain("• Bring a towel.");
    expect(t).toContain("{fee}");
  });

  it("reads saved choices safely", () => {
    expect(contractChoices(null)).toBeNull();
    expect(contractChoices({ notice: "zz", deposit: 500, off: ["away", "bad"] })).toEqual({ ...DEFAULT_CONTRACT, off: ["away"] });
    expect(sameContract(contractChoices({})!, DEFAULT_CONTRACT)).toBe(true);
  });
});

describe("catchUpAfterBackMessage", () => {
  const at = new Date(2026, 10, 18, 8, 30).toISOString();
  const missed = new Date(2026, 10, 11, 8, 30).toISOString();
  it("says the catch-up came off the calendar", () => {
    expect(catchUpAfterBackMessage("Sharde", { starts_at: at, status: "removed", makeup_for: null }, null)).toBe(
      "Sharde's catch-up on Wed 18 Nov at 08:30 isn't needed any more, so it came off the calendar. That slot is free again."
    );
  });
  it("says which owed session it counts for now", () => {
    expect(catchUpAfterBackMessage("Sharde", { starts_at: at, status: "done", makeup_for: "x" }, { starts_at: missed })).toContain(
      "now counts for the session missed on Wed 11 Nov at 08:30"
    );
  });
  it("says it stays as a normal session", () => {
    expect(catchUpAfterBackMessage("Sharde", { starts_at: at, status: "done", makeup_for: null }, null)).toContain("stays on the calendar as a normal session");
  });
});
