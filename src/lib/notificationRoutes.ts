// Where tapping a phone notification takes you. The server puts a `type` (and
// usually the client's id) in each push's data (0034, 0056, 0058, 0075, 0117 and
// others); this turns it into a screen for the person who got it. Anything
// not listed just opens the app where it was.

// What a trainer's tap opens (GRIZZ, 2026-12-05): the exact thing the push is
// about, on the side of the app it belongs to.
// - "one" pages are the 1 on 1 side's tabs; openSession opens that session's
//   sheet, focus scrolls to a part of the page.
// - "evolution" pages are the Evolution side's tabs.
// - ClientDetail goes to whichever side that client is on (1 on 1 only
//   clients on 1 on 1, everyone else on Evolution).
// - Everything else is a page over the tabs, so the side stays as it is.
export type OneTab = "OneToday" | "OneCalendar" | "OneClients" | "OneInvoices";
export type ClientDetailOpen = "videos" | "history" | "checks" | "log" | "progress" | "injuries" | "login" | "plan";
export type TrainerRoute =
  | { stack: "trainer"; screen: OneTab; openSession?: string; focus?: "catchUps" }
  | { stack: "trainer"; screen: "Dashboard" | "Clients"; openProofFor?: string }
  | { stack: "trainer"; screen: "Trainers"; openId?: string }
  | { stack: "trainer"; screen: "Profile" }
  | { stack: "trainer"; screen: "VideoCheckIns" }
  | { stack: "trainer"; screen: "Billing" | "Challenges" | "Award" | "AwardAdmin" }
  | { stack: "trainer"; screen: "TrainerProblems"; problemId?: string }
  | {
      stack: "trainer";
      screen: "ClientDetail";
      clientId: string;
      tab?: "overview" | "checkins" | "habits" | "training" | "diet";
      open?: ClientDetailOpen;
    };

export type NotificationRoute =
  | { stack: "any"; screen: "Inbox"; messageId?: string }
  | { stack: "client"; screen: "CheckIn" | "Habits" | "Exercises" | "Profile" }
  | { stack: "client"; screen: "Timers" }
  | { stack: "client"; screen: "VideoCheckIn" }
  | { stack: "client"; screen: "MySessions"; tab?: "sessions" | "invoices" }
  | TrainerRoute;

/** The 1 on 1 or Evolution side a trainer page is on; null when it sits over either. */
export function sideOf(route: TrainerRoute): "one" | "evolution" | "client" | null {
  if (route.screen.startsWith("One")) return "one";
  if (route.screen === "Dashboard" || route.screen === "Clients" || route.screen === "Trainers") return "evolution";
  if (route.screen === "ClientDetail") return "client";
  return null;
}

const CLIENT_SCREENS: Record<string, "CheckIn" | "Habits" | "Exercises" | "Profile"> = {
  injury_check: "CheckIn",
  steps: "CheckIn",
  client_activated: "CheckIn",
  catch_up: "Exercises",
  plan_next_week: "Exercises",
  deload_due: "Exercises",
  achievement: "Exercises",
  habit_win: "Habits",
  challenge_started: "Habits",
  plan_expiring: "Profile",
  weigh_in: "Profile",
  plan_expired: "Profile",
};

export function notificationRoute(
  data: Record<string, unknown> | null | undefined,
  role: "client" | "trainer" | null
): NotificationRoute | null {
  const type = typeof data?.type === "string" ? data.type : null;
  if (!type || !role) return null;
  if (role === "client") {
    if (type === "video_checkin") return { stack: "client", screen: "VideoCheckIn" };
    // In-person sessions (0168): My sessions, or its invoices.
    if (type === "live_session" || type === "live_session_confirm" || type === "live_session_ask") return { stack: "client", screen: "MySessions", tab: "sessions" };
    if (type === "session_invoice" || type === "session_invoices") return { stack: "client", screen: "MySessions", tab: "invoices" };
    // A message from the coach opens on its own page in the 🔔 inbox (0232),
    // where it can always be found again.
    if (type === "coach_message") {
      const messageId = typeof data?.messageId === "string" && data.messageId ? data.messageId : undefined;
      return { stack: "any", screen: "Inbox", messageId };
    }
    // Trainer of the Half-Year proof videos (0195) are asked for on the Today tab.
    if (type === "award_proof") return { stack: "client", screen: "CheckIn" };
    if (type === "timer_workout") return { stack: "client", screen: "Timers" };
    const screen = CLIENT_SCREENS[type];
    return screen ? { stack: "client", screen } : null;
  }
  return trainerRoute(type, data ?? {});
}

const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);

function trainerRoute(type: string, data: Record<string, unknown>): TrainerRoute | null {
  const clientId = str(data.clientId) ?? str(data.client_id);
  const client = (tab?: "overview" | "checkins" | "habits" | "training" | "diet", open?: ClientDetailOpen): TrainerRoute | null =>
    clientId ? { stack: "trainer", screen: "ClientDetail", clientId, tab, open } : null;

  // 1 on 1 sessions (0168). "Did your 17:00 happen?", a client cancelling, or
  // saying a session didn't happen: that session's sheet, ready to fix.
  if (type === "live_session_ask" || type === "live_session" || type === "live_session_confirm") {
    const ids = Array.isArray(data.sessionIds) ? data.sessionIds : [];
    const openSession = str(data.sessionId) ?? str(ids[0]);
    const about = str(data.about);
    if (about === "catch_ups") return { stack: "trainer", screen: "OneToday", focus: "catchUps" };
    if (about === "unpaid") return { stack: "trainer", screen: "OneInvoices" };
    if (about === "agreement") return { stack: "trainer", screen: "OneClients" };
    return { stack: "trainer", screen: "OneToday", openSession };
  }
  if (type === "session_invoice" || type === "session_invoices") return { stack: "trainer", screen: "OneInvoices" };
  if (type === "video_checkin") return { stack: "trainer", screen: "VideoCheckIns" };

  // About one client: their page, opened on the part the push is about.
  if (type === "form_video") return client("training", "videos");
  if (type === "history_import") return client("training", "history");
  // A sore exercise (0232 sends it as checkin_wellbeing with about: pain) sits with the Training tab's alerts.
  if (type === "checkin_wellbeing") return data.about === "pain" ? client("training", "checks") : client("checkins");
  if (type === "injury_check") return client("overview", "injuries");
  if (type === "workout_session" || type === "workout_star") return client("training", "log");
  if (type === "achievement") return client("training", "progress");
  if (type === "habit_win") return client("habits");
  // 2 kg or more since their meals were made (0253): the Update the plan card.
  if (type === "weight_change") return client("diet");
  if (type === "training_level") return client("overview");
  if (type === "deload_due" || type === "plan_next_week" || type === "workout_swap") return client("training", "checks");
  if (type === "problem_reply") return client("overview");
  if (type === "client_plan_expired" || type === "client_plan_expiring") return client("overview", "plan") ?? { stack: "trainer", screen: "Clients" };
  if (type === "login_help") {
    if (clientId) return client("overview", "login");
    const trainerId = str(data.trainerId);
    return trainerId ? { stack: "trainer", screen: "Trainers", openId: trainerId } : { stack: "trainer", screen: "Dashboard" };
  }
  // A client's proof of payment opens on the Clients list, ready to check and activate.
  if (type === "payment_proof") return clientId ? { stack: "trainer", screen: "Clients", openProofFor: clientId } : { stack: "trainer", screen: "Billing" };
  if (type === "client_signup") return { stack: "trainer", screen: "Clients" };
  if (type === "planning_reminder" || type === "checkin_nudge") return { stack: "trainer", screen: "Dashboard" };

  if (type === "trainer_problem" || type === "trainer_problem_reply") return { stack: "trainer", screen: "TrainerProblems", problemId: str(data.problemId) };
  if (type === "award_monthly" || type === "award_reveal") return { stack: "trainer", screen: "Award" };
  if (type === "award_admin") return { stack: "trainer", screen: "AwardAdmin" };
  if (type === "challenge_done" || type === "challenge_shared") return { stack: "trainer", screen: "Challenges" };

  // The owner: a trainer's row on the Trainers tab, or Billing.
  if (type === "trainer_signup" || type === "trainer_cancelled") return { stack: "trainer", screen: "Trainers", openId: str(data.trainerId) };
  if (type === "billing_summary" || type === "client_fees_summary" || type === "trainer_plan_overdue" || type === "trainer_fees_overdue" || type === "trainer_free_use_ending")
    return { stack: "trainer", screen: "Billing" };
  if (type === "trial_reminder") return data.trainerId ? { stack: "trainer", screen: "Billing" } : { stack: "trainer", screen: "Profile" };
  // The trainer's own plan, fees, free use and referral code are on their Profile.
  if (
    [
      "plan_due",
      "plan_overdue",
      "client_fees",
      "client_fees_overdue",
      "free_use_started",
      "free_use_ending",
      "free_use_ended",
      "trainer_cancel_reminder",
      "trainer_cancel_ended",
      "trainer_approved",
      "referral_signup",
      "referral_approved",
    ].includes(type)
  )
    return { stack: "trainer", screen: "Profile" };
  return null;
}
