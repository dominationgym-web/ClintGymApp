import type { HrInputs, HrZoneKey } from "@/lib/heartRateZones";
import type { StabilityArea } from "@/lib/stability";
import type { TrainerGuideKey } from "@/lib/trainerGuides";
import type { CompositeScreenProps, NavigatorScreenParams } from "@react-navigation/native";
import type { BottomTabScreenProps } from "@react-navigation/bottom-tabs";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { SectionKey } from "@/lib/sections";

export type AuthStackParamList = {
  Welcome: undefined;
  // `coach` shows the coach version of the login screen (same sign-in,
  // coach-facing wording and an "apply to coach" link).
  Login: { coach?: boolean } | undefined;
  Signup: undefined;
  TrainerSignup: undefined;
  // How to get a new password (GRIZZ, 2026-11-09); coach = the trainer wording.
  ForgotPassword: { coach?: boolean; email?: string } | undefined;
};

// "Exercises" is the tab called Training (app-flow review C1, 2026-10-18); the
// key stays so notification taps and old links still land on it. The old
// Video log tab is now the FormVideos page, opened from Profile or the set log.
export type ClientTabParamList = {
  // The client's laptop view (GRIZZ, 2026-10-27): only on a wide website window.
  MyWeek: undefined;
  Lifts: undefined;
  Body: undefined;
  Food: undefined;
  CheckIn: undefined;
  Nutrition: undefined;
  Habits: undefined;
  Reset: undefined;
  Exercises: undefined;
  // A live-client-only client's in-person sessions (0169).
  Sessions: undefined;
  // open: the Profile heading to show opened, e.g. "pay" from the plan-ending banner.
  Profile: { open?: "pay" | "progress" } | undefined;
};

export type ClientStackParamList = {
  ClientTabs: NavigatorScreenParams<ClientTabParamList> | undefined;
  // open: the heading to show opened on arrival, e.g. "Cycle tracker".
  Section: { sectionKey: SectionKey; open?: string; shop?: boolean };
  Search: undefined;
  SuggestionBox: undefined;
  // The 🔔 inbox (0232): messageId opens that coach message.
  Inbox: { messageId?: string } | undefined;
  Welcome: undefined;
  AppGuide: undefined;
  Stability: undefined;
  Recovery: undefined;
  // The client's form videos and their coach's feedback (was the Video log tab).
  FormVideos: undefined;
  // EMOM, Tabata and interval timers (0152); tab "saved" from a coach's new timer.
  Timers: { tab?: "saved" } | undefined;
  // Weekly video check-in with the coach (0155).
  VideoCheckIn: undefined;
  // Heart rate zones from the coach (0237), and the live speedometer or a resting measurement.
  HeartRateZones: undefined;
  HeartRate: { mode?: "session" | "resting"; zone?: HrZoneKey } | undefined;
  // In-person sessions with the coach, cancelling and invoices (0168).
  MySessions: { tab?: "sessions" | "invoices" } | undefined;
  // Which notification groups the client gets (0159).
  NotificationSettings: undefined;
  // How to use the app, notifications and the welcome, on one menu line (2026-10-27).
  HelpSettings: undefined;
};

export type OneTabParams = { openSession?: string; focus?: "catchUps"; tapped?: number } | undefined;

export type TrainerTabParamList = {
  // The 1 on 1 side (GRIZZ, 2026-11-01): in-person sessions only.
  // From a notification (GRIZZ, 2026-12-05): openSession opens that session's
  // sheet, focus scrolls to a part of the page; tapped makes each tap count.
  OneToday: OneTabParams;
  OneCalendar: OneTabParams;
  OneClients: OneTabParams;
  OneNutrition: undefined;
  OneInvoices: OneTabParams;
  // The same Profile page as on Evolution (GRIZZ, 2026-11-06).
  OneProfile: undefined;
  // The Evolution side: online clients.
  Dashboard: undefined;
  // openProofFor opens that client's proof of payment (from its notification).
  Clients: { openProofFor?: string; tapped?: number } | undefined;
  Programs: undefined;
  TrainerProfile: undefined;
  // Only for the app owner (0029). openId opens that trainer's row, e.g. from a problem they sent (0151).
  Trainers: { openId?: string } | undefined;
};

export type TrainerStackParamList = {
  TrainerTabs: NavigatorScreenParams<TrainerTabParamList> | undefined;
  Search: undefined;
  SuggestionBox: undefined;
  // The 🔔 inbox (0232): messageId opens that coach message.
  Inbox: { messageId?: string } | undefined;
  // Trainer problems (0151): problemId opens that one, e.g. from its notification.
  TrainerProblems: { problemId?: string } | undefined;
  // Monthly challenges (0153): pick one for all clients and see who's winning.
  Challenges: undefined;
  // One file with all clients' history (0190).
  BulkImport: undefined;
  // Weekly video check-ins (0155): bookings, free times and call setup.
  VideoCheckIns: undefined;
  // The coach's holidays (0205), shown on the clients' apps.
  Holidays: undefined;
  // In-person session booking, cancellations and invoices (0168).
  LiveSessions: { tab?: "todo" | "calendar" | "clients" | "invoices" | "setup"; openSession?: string } | undefined;
  // `tab` opens the client on that tab, e.g. "training" from the recovery check;
  // `open` opens one heading on it, e.g. "videos" from the Dashboard's Watch link.
  // With no `tab` it opens on the tab the trainer used last (2026-10-27).
  // A client's heart rate zones and speedometer run on the trainer's phone (GRIZZ, 2026-11-25).
  HeartRateLive: { clientId: string; name: string; mode?: "session" | "resting"; zone?: HrZoneKey; inputs?: HrInputs };
  // From a notification, `open` can also be a heading on the Overview (injuries, login, plan).
  ClientDetail: {
    clientId: string;
    tab?: "training" | "overview" | "diet" | "checkins" | "habits";
    open?: "videos" | "history" | "checks" | "log" | "progress" | "injuries" | "login" | "plan";
  };
  // Live 1-on-1: the client's own workout screen, run by their trainer (0134).
  // `self`: the trainer training themselves (0146).
  LiveWorkout: { clientId: string; name: string; self?: boolean; /** Opened from a 1 on 1 calendar session: Finish marks it trained. */ sessionId?: string };
  // Group live session (0138): up to 4 clients at once, starting with this one.
  GroupLive: { clientId?: string; /** A joint 1 on 1 session: everyone in it, and their calendar sessions. */ clientIds?: string[]; sessionIds?: string[] } | undefined;
  // draftId carries on with a saved draft (0230); programId changes a saved program.
  ProgramBuilder: { draftId?: string; programId?: string } | undefined;
  Billing: undefined;
  // Client sign-ups, reached from the 1 on 1 menu while the Evolution side
  // (where the Clients tab lives) is switched off (0192).
  SignUps: { openProofFor?: string } | undefined;
  TrainerGuide: { guideKey: TrainerGuideKey };
  // Every coaching guide, on one menu line (2026-10-27).
  CoachingGuides: undefined;
  AppGuide: undefined;
  // area opens that body area straight away (from an injury a client reported).
  Stability: { area?: StabilityArea } | undefined;
  Timers: undefined;
  // Trainer of the Half-Year (0194): the trainer's page, and the owner's admin page.
  // preview: the owner sees what trainers will see, even while the award is off.
  Award: { preview?: boolean } | undefined;
  AwardAdmin: undefined;
};

export type TrainerTabScreenProps<T extends keyof TrainerTabParamList> = CompositeScreenProps<
  BottomTabScreenProps<TrainerTabParamList, T>,
  NativeStackScreenProps<TrainerStackParamList>
>;
