import { describe, expect, it } from "vitest";
import { notificationRoute, sideOf } from "@/lib/notificationRoutes";

describe("notificationRoute", () => {
  it("opens monthly challenges", () => {
    expect(notificationRoute({ type: "challenge_started" }, "client")).toEqual({ stack: "client", screen: "Habits" });
    expect(notificationRoute({ type: "challenge_done", clientId: "c1" }, "trainer")).toEqual({ stack: "trainer", screen: "Challenges" });
    expect(notificationRoute({ type: "challenge_shared" }, "trainer")).toEqual({ stack: "trainer", screen: "Challenges" });
  });

  it("opens the video check-in page for either side", () => {
    expect(notificationRoute({ type: "video_checkin", checkinId: "v1" }, "client")).toEqual({ stack: "client", screen: "VideoCheckIn" });
    expect(notificationRoute({ type: "video_checkin", checkinId: "v1" }, "trainer")).toEqual({ stack: "trainer", screen: "VideoCheckIns" });
    expect(notificationRoute({ type: "checkin_nudge" }, "trainer")).toEqual({ stack: "trainer", screen: "Dashboard" });
  });

  it("opens live sessions and their invoices", () => {
    expect(notificationRoute({ type: "live_session_confirm", sessionId: "s1" }, "client")).toEqual({ stack: "client", screen: "MySessions", tab: "sessions" });
    expect(notificationRoute({ type: "live_session_ask", clientId: "c1" }, "trainer")).toEqual({ stack: "trainer", screen: "OneToday", openSession: undefined });
    expect(notificationRoute({ type: "session_invoice" }, "client")).toEqual({ stack: "client", screen: "MySessions", tab: "invoices" });
    expect(notificationRoute({ type: "session_invoices" }, "trainer")).toEqual({ stack: "trainer", screen: "OneInvoices" });
  });

  it("sends a client to the right tab", () => {
    expect(notificationRoute({ type: "coach_message", messageId: "m1" }, "client")).toEqual({ stack: "any", screen: "Inbox", messageId: "m1" });
    expect(notificationRoute({ type: "catch_up" }, "client")).toEqual({ stack: "client", screen: "Exercises" });
    expect(notificationRoute({ type: "timer_workout", timerId: "t1" }, "client")).toEqual({ stack: "client", screen: "Timers" });
  });

  it("opens a trainer on the client the push is about", () => {
    expect(notificationRoute({ type: "form_video", client_id: "c1" }, "trainer")).toEqual({
      stack: "trainer",
      screen: "ClientDetail",
      clientId: "c1",
      tab: "training",
      open: "videos",
    });
    expect(notificationRoute({ type: "history_import", client_id: "c4" }, "trainer")).toEqual({
      stack: "trainer",
      screen: "ClientDetail",
      clientId: "c4",
      tab: "training",
      open: "history",
    });
    expect(notificationRoute({ type: "problem_reply", clientId: "c2" }, "trainer")).toEqual({ stack: "trainer", screen: "ClientDetail", clientId: "c2", tab: "overview" });
    expect(notificationRoute({ type: "client_signup", clientId: "c3" }, "trainer")).toEqual({ stack: "trainer", screen: "Clients" });
    expect(notificationRoute({ type: "login_help", clientId: "c4" }, "trainer")).toEqual({ stack: "trainer", screen: "ClientDetail", clientId: "c4", tab: "overview", open: "login" });
    expect(notificationRoute({ type: "login_help", trainerId: "t1" }, "trainer")).toEqual({ stack: "trainer", screen: "Trainers", openId: "t1" });
    expect(notificationRoute({ type: "login_help" }, "trainer")).toEqual({ stack: "trainer", screen: "Dashboard" });
  });

  it("sends a trainer's proof of payment to the owner's Billing", () => {
    expect(notificationRoute({ type: "payment_proof", client_id: null, trainer_id: "t1" }, "trainer")).toEqual({ stack: "trainer", screen: "Billing" });
    expect(notificationRoute({ type: "payment_proof", client_id: "c1" }, "trainer")).toEqual({ stack: "trainer", screen: "Clients", openProofFor: "c1" });
  });

  it("opens the problem a trainer sent, or the owner's reply", () => {
    expect(notificationRoute({ type: "trainer_problem", problemId: "p1" }, "trainer")).toEqual({
      stack: "trainer",
      screen: "TrainerProblems",
      problemId: "p1",
    });
    expect(notificationRoute({ type: "trainer_problem_reply" }, "trainer")).toEqual({ stack: "trainer", screen: "TrainerProblems", problemId: undefined });
  });

  it("ignores unknown pushes and missing roles", () => {
    expect(notificationRoute({ type: "something_new" }, "trainer")).toBeNull();
    expect(notificationRoute({ type: "coach_message" }, null)).toBeNull();
    expect(notificationRoute(undefined, "client")).toBeNull();
  });
});

describe("Trainer of the Half-Year pushes (0195)", () => {
  it("opens the right page", () => {
    expect(notificationRoute({ type: "award_proof" }, "client")).toEqual({ stack: "client", screen: "CheckIn" });
    expect(notificationRoute({ type: "award_monthly" }, "trainer")).toEqual({ stack: "trainer", screen: "Award" });
    expect(notificationRoute({ type: "award_reveal" }, "trainer")).toEqual({ stack: "trainer", screen: "Award" });
    expect(notificationRoute({ type: "award_admin" }, "trainer")).toEqual({ stack: "trainer", screen: "AwardAdmin" });
  });
});

describe("trainer taps open the exact thing (GRIZZ, 2026-12-05)", () => {
  it("opens the 1 on 1 session the push is about", () => {
    expect(notificationRoute({ type: "live_session_ask", clientId: "c1", sessionIds: ["s1", "s2"] }, "trainer")).toEqual({
      stack: "trainer",
      screen: "OneToday",
      openSession: "s1",
    });
    expect(notificationRoute({ type: "live_session", clientId: "c1", sessionId: "s9" }, "trainer")).toEqual({
      stack: "trainer",
      screen: "OneToday",
      openSession: "s9",
    });
    expect(notificationRoute({ type: "live_session", about: "catch_ups" }, "trainer")).toEqual({ stack: "trainer", screen: "OneToday", focus: "catchUps" });
    expect(notificationRoute({ type: "live_session", about: "unpaid" }, "trainer")).toEqual({ stack: "trainer", screen: "OneInvoices" });
    expect(notificationRoute({ type: "live_session", about: "agreement", clientId: "c1" }, "trainer")).toEqual({ stack: "trainer", screen: "OneClients" });
  });

  it("opens the client on the part the push is about", () => {
    const at = (data: Record<string, unknown>) => notificationRoute({ clientId: "c1", ...data }, "trainer");
    expect(at({ type: "checkin_wellbeing" })).toMatchObject({ screen: "ClientDetail", tab: "checkins" });
    expect(at({ type: "checkin_wellbeing", about: "pain" })).toMatchObject({ screen: "ClientDetail", tab: "training", open: "checks" });
    expect(at({ type: "injury_check" })).toMatchObject({ tab: "overview", open: "injuries" });
    expect(at({ type: "workout_session" })).toMatchObject({ tab: "training", open: "log" });
    expect(at({ type: "achievement" })).toMatchObject({ tab: "training", open: "progress" });
    expect(at({ type: "habit_win" })).toMatchObject({ tab: "habits" });
    expect(at({ type: "client_plan_expired" })).toMatchObject({ tab: "overview", open: "plan" });
  });

  it("knows which side each page is on", () => {
    expect(sideOf({ stack: "trainer", screen: "OneInvoices" })).toBe("one");
    expect(sideOf({ stack: "trainer", screen: "Dashboard" })).toBe("evolution");
    expect(sideOf({ stack: "trainer", screen: "ClientDetail", clientId: "c1" })).toBe("client");
    expect(sideOf({ stack: "trainer", screen: "Billing" })).toBeNull();
  });

  it("sends the trainer's own plan and referral pushes to their Profile, the owner's to Billing", () => {
    expect(notificationRoute({ type: "plan_due" }, "trainer")).toEqual({ stack: "trainer", screen: "Profile" });
    expect(notificationRoute({ type: "referral_signup", trainerId: "t2" }, "trainer")).toEqual({ stack: "trainer", screen: "Profile" });
    expect(notificationRoute({ type: "billing_summary" }, "trainer")).toEqual({ stack: "trainer", screen: "Billing" });
    expect(notificationRoute({ type: "trainer_signup", trainerId: "t2" }, "trainer")).toEqual({ stack: "trainer", screen: "Trainers", openId: "t2" });
  });
});
