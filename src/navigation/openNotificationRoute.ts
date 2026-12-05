import { StackActions } from "@react-navigation/native";
import { navigationRef } from "@/navigation/navigationRef";
import { sideOf, type NotificationRoute, type TrainerRoute } from "@/lib/notificationRoutes";
import { currentTrainerSide, switchTrainerSide, type TrainerSide } from "@/context/TrainerSideContext";
import { supabase } from "@/lib/supabase";

// Tapping a notification opens the screen it is about (notificationRoutes.ts).

export function openRoute(route: NotificationRoute) {
  if (route.screen === "Inbox") navigationRef.navigate("Inbox", { messageId: route.messageId });
  else if (route.stack === "trainer") openTrainerRoute(route).catch(() => undefined);
  else if (route.screen === "Timers") navigationRef.navigate("Timers", { tab: "saved" });
  else if (route.screen === "VideoCheckIn") navigationRef.navigate("VideoCheckIn");
  else if (route.screen === "MySessions") navigationRef.navigate("MySessions", { tab: route.tab });
  else navigationRef.navigate("ClientTabs", { screen: route.screen }, { pop: true });
}

// The side a client's page belongs on: 1 on 1 only clients on 1 on 1, everyone else on Evolution.
async function clientSide(clientId: string): Promise<TrainerSide> {
  const { data } = await supabase.from("clients").select("live_only").eq("id", clientId).maybeSingle();
  return data?.live_only ? "one" : "evolution";
}

// The tabs change with the side, so wait for the new side's tab to be there
// before going to it (at most 2 seconds).
function whenTabReady(name: string, go: () => void) {
  const started = Date.now();
  const check = () => {
    const tabs = navigationRef.getRootState()?.routes.find((r) => r.name === "TrainerTabs")?.state;
    if ((tabs?.routeNames as string[] | undefined)?.includes(name) || Date.now() - started > 2000) go();
    else setTimeout(check, 50);
  };
  check();
}

function goToTab(name: string, params?: object) {
  whenTabReady(name, () =>
    // pop: true, or React Navigation stacks a second set of tabs (navigate-to-tabs-pop).
    navigationRef.navigate("TrainerTabs", { screen: name, params } as never, { pop: true })
  );
}

async function openTrainerRoute(route: TrainerRoute) {
  // GRIZZ, 2026-12-05: a notification about the other side switches to it.
  const wants = sideOf(route);
  if (wants === "client" && route.screen === "ClientDetail") switchTrainerSide(await clientSide(route.clientId));
  else if (wants === "one") switchTrainerSide("one");
  else if (wants === "evolution" && !switchTrainerSide("evolution")) {
    // Evolution is switched off: sign-ups and proofs are on the 1 on 1 menu's Clients and sign-ups page.
    if (route.screen === "Clients") navigationRef.navigate("SignUps", { openProofFor: route.openProofFor });
    else navigationRef.navigate("Inbox");
    return;
  }

  switch (route.screen) {
    case "OneToday":
    case "OneCalendar":
    case "OneClients":
    case "OneInvoices":
      // A new key each tap, so the same session can be opened twice in a row.
      return goToTab(route.screen, { openSession: route.openSession, focus: route.focus, tapped: Date.now() });
    case "Dashboard":
      return goToTab("Dashboard");
    case "Clients":
      return goToTab("Clients", { openProofFor: route.openProofFor, tapped: Date.now() });
    case "Trainers":
      return goToTab("Trainers", { openId: route.openId });
    case "Profile":
      return goToTab(currentTrainerSide() === "evolution" ? "TrainerProfile" : "OneProfile");
    case "ClientDetail":
      // Pushed, so a client page that's already open doesn't keep its old tab.
      return navigationRef.dispatch(StackActions.push("ClientDetail", { clientId: route.clientId, tab: route.tab, open: route.open }));
    case "TrainerProblems":
      return navigationRef.navigate("TrainerProblems", { problemId: route.problemId });
    default:
      return navigationRef.navigate(route.screen);
  }
}
