import { registerForCoachMessages } from "@/lib/notifications";
import { useTrainerBrand } from "@/hooks/useTrainerBrand";
import React, { useContext, useEffect, useState } from "react";
import { BackHandler, View } from "react-native";
import { NavigationContext, StackActions } from "@react-navigation/native";
import { BottomTabBar, createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { tabIcon } from "@/navigation/tabIcon";
import { BRAND_GOLD } from "@/lib/brand";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import type { TrainerStackParamList, TrainerTabParamList } from "@/navigation/types";
import TrainerDashboardScreen from "@/screens/trainer/TrainerDashboardScreen";
import ClientsScreen from "@/screens/trainer/ClientsScreen";
import GroupLiveScreen from "@/screens/trainer/GroupLiveScreen";
import ClientDetailScreen from "@/screens/trainer/ClientDetailScreen";
import TrainerProfileScreen from "@/screens/trainer/TrainerProfileScreen";
import TrainersScreen from "@/screens/trainer/TrainersScreen";
import BillingScreen from "@/screens/trainer/BillingScreen";
import ProgramsScreen from "@/screens/trainer/ProgramsScreen";
import ProgramBuilderScreen from "@/screens/trainer/ProgramBuilderScreen";
import TrainerSearchScreen from "@/screens/trainer/TrainerSearchScreen";
import { TrainerAppGuideScreen } from "@/screens/AppGuideScreen";
import CoachingGuidesScreen from "@/screens/trainer/CoachingGuidesScreen";
import TrainerGuideScreen from "@/screens/trainer/TrainerGuideScreen";
import { trainerGuide } from "@/lib/trainerGuides";
import TrainerMenuButton from "@/components/TrainerMenuButton";
import InboxScreen from "@/screens/InboxScreen";
import SuggestionBoxScreen from "@/screens/SuggestionBoxScreen";
import TrainerProblemsScreen from "@/screens/trainer/TrainerProblemsScreen";
import AwardScreen from "@/screens/trainer/AwardScreen";
import AwardAdminScreen from "@/screens/trainer/AwardAdminScreen";
import ChallengesScreen from "@/screens/trainer/ChallengesScreen";
import BulkImportScreen from "@/screens/trainer/BulkImportScreen";
import VideoCheckInsScreen from "@/screens/trainer/VideoCheckInsScreen";
import HolidaysScreen from "@/screens/trainer/HolidaysScreen";
import LiveSessionsScreen from "@/screens/trainer/LiveSessionsScreen";
import OneNutritionScreen from "@/screens/trainer/OneNutritionScreen";
import { TrainerSideProvider, TrainerSideSwitch, useTrainerSide } from "@/context/TrainerSideContext";
import StabilityScreen from "@/screens/client/StabilityScreen";
import { useAuth } from "@/context/AuthContext";
import ExerciseLibraryScreen from "@/screens/client/ExerciseLibraryScreen";
import { LiveClientProvider } from "@/context/LiveClientContext";
import LiveHeartRateLayer from "@/components/LiveHeartRateLayer";
import { HeartRateSession } from "@/screens/client/HeartRateScreen";
import ReferralPopup from "@/components/ReferralPopup";
import LinkNewClientPopup from "@/components/LinkNewClientPopup";
import AppLockSuggestPopup from "@/components/AppLockSuggestPopup";
import { SetupGuideBar, SetupGuideProvider } from "@/components/SetupGuide";
import TimersScreen from "@/screens/TimersScreen";
import VideoCheckInDayPopup from "@/components/VideoCheckInDayPopup";
import TrainerSidebar, { useCurrentRoute } from "@/components/TrainerSidebar";
import ClientListPanel from "@/components/ClientListPanel";
import { useWideScreen } from "@/hooks/useWideScreen";
import { navigationRef } from "@/navigation/navigationRef";
import { themeBg, themeBorder, themeText, themedStyles } from "@/lib/theme";
import { headingFont } from "@/lib/fonts";

const Tab = createBottomTabNavigator<TrainerTabParamList>();
const Stack = createNativeStackNavigator<TrainerStackParamList>();

// The 1 on 1 side's tabs: one page each of the live sessions screen.
const OneToday = () => <LiveSessionsScreen only="todo" />;
const OneCalendar = () => <LiveSessionsScreen only="calendar" />;
const OneClients = () => <LiveSessionsScreen only="clients" />;
const OneInvoices = () => <LiveSessionsScreen only="invoices" />;

// After switching between 1 on 1 and Evolution, the phone's Back button (once
// the tabs on this side have nothing left to go back to) takes the trainer
// back to the side they came from, instead of closing the app.
function useBackToOtherSide() {
  const navigation = useContext(NavigationContext);
  const { cameFrom, backToCameFrom } = useTrainerSide();
  useEffect(() => {
    if (!cameFrom) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (navigation && !navigation.isFocused()) return false;
      // Tabs on this side still to go back through come first.
      if (navigationRef.isReady() && navigationRef.canGoBack()) return false;
      backToCameFrom();
      return true;
    });
    return () => sub.remove();
  }, [cameFrom, navigation, backToCameFrom]);
}

function TrainerTabs() {
  const { trainer } = useAuth();
  // 1 on 1 or Evolution (GRIZZ, 2026-11-01): the switch sits in the header.
  const { side } = useTrainerSide();
  useBackToOtherSide();
  // On a laptop the sidebar has every tab and menu page (TrainerSidebar).
  const wide = useWideScreen();
  return (
    <Tab.Navigator
      // Back goes to the tab you were on before, one at a time (GRIZZ, 2026-11-01).
      backBehavior="history"
      // The setup guide's step card sits just above the tabs (GRIZZ, 2026-11-10).
      tabBar={(props) => (
        <>
          <SetupGuideBar />
          {wide ? null : <BottomTabBar {...props} />}
        </>
      )}
      screenOptions={{
        headerStyle: { backgroundColor: themeBg("#0F172A") },
        headerTintColor: themeText("#fff"),
        headerTitleStyle: headingFont(18),
        headerRight: wide ? undefined : () => <TrainerMenuButton />,
        headerTitle: wide ? undefined : () => <TrainerSideSwitch />,
        headerTitleAlign: "left",
        tabBarStyle: { backgroundColor: themeBg("#0F172A"), borderTopColor: themeBorder("#1E293B") },
        // So the typing box sits right on the keyboard, not above the tab bar.
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: themeText(BRAND_GOLD),
        tabBarInactiveTintColor: themeText("#64748B"),
      }}
    >
      {side === "one" ? (
        <>
          <Tab.Screen name="OneToday" component={OneToday} options={{ title: "Today", tabBarIcon: tabIcon("today") }} />
          <Tab.Screen name="OneCalendar" component={OneCalendar} options={{ title: "Calendar", tabBarIcon: tabIcon("calendar") }} />
          <Tab.Screen name="OneClients" component={OneClients} options={{ title: "Clients", tabBarIcon: tabIcon("people") }} />
          <Tab.Screen name="OneNutrition" component={OneNutritionScreen} options={{ title: "Nutrition", tabBarIcon: tabIcon("nutrition") }} />
          <Tab.Screen name="OneInvoices" component={OneInvoices} options={{ title: "Invoices", tabBarIcon: tabIcon("receipt") }} />
          <Tab.Screen name="OneProfile" component={TrainerProfileScreen} options={{ title: "Profile", tabBarIcon: tabIcon("person-circle") }} />
        </>
      ) : (
        <>
          <Tab.Screen name="Dashboard" component={TrainerDashboardScreen} options={{ title: "Today", tabBarIcon: tabIcon("today") }} />
          <Tab.Screen name="Clients" component={ClientsScreen} options={{ tabBarIcon: tabIcon("people") }} />
          <Tab.Screen name="Programs" component={ProgramsScreen} options={{ tabBarIcon: tabIcon("barbell") }} />
          {trainer?.is_owner ? (
            <Tab.Screen name="Trainers" component={TrainersScreen} options={{ tabBarIcon: tabIcon("ribbon") }} />
          ) : null}
          <Tab.Screen
            name="TrainerProfile"
            component={TrainerProfileScreen}
            options={{ title: "Profile", tabBarIcon: tabIcon("person-circle") }}
          />
        </>
      )}
    </Tab.Navigator>
  );
}

export default function TrainerNavigator() {
  // Remembers the trainer's own logo for the log-in screen on this phone.
  useTrainerBrand();
  // So the trainer's phone gets a notification when a client reports pain,
  // fatigue or mental exhaustion (0055). Installed app only.
  useEffect(() => {
    registerForCoachMessages();
  }, []);
  // Laptop layout (GRIZZ, 2026-10-27): the sidebar, and the client list beside
  // the Clients tab and each client's page. The stack stays in the same place
  // either way, so resizing the window never loses the page that's open.
  const wide = useWideScreen();
  const current = useCurrentRoute();
  const onClients = current?.name === "Clients" || current?.name === "ClientDetail";
  const openClientId = current?.name === "ClientDetail" ? (current.params?.clientId as string | undefined) : undefined;
  // The list loads again on coming back to the Clients tab, e.g. after archiving a client.
  const [clientsReload, setClientsReload] = useState(0);
  useEffect(() => {
    if (current?.name === "Clients") setClientsReload((k) => k + 1);
  }, [current?.name]);
  const openClient = (clientId: string) => {
    if (clientId === openClientId) return;
    // One client page at a time, so Back still goes to where the trainer came from.
    if (openClientId) navigationRef.dispatch(StackActions.replace("ClientDetail", { clientId }));
    else navigationRef.navigate("ClientDetail", { clientId });
  };
  return (
    <TrainerSideProvider>
      <SetupGuideProvider>
      <ReferralPopup />
      {/* A new sign-up: link them to their name on the 1 on 1 calendar (0208). */}
      <LinkNewClientPopup />
      <AppLockSuggestPopup />
      <View style={styles.row}>
        {wide ? <TrainerSidebar /> : null}
        {wide && onClients ? (
          <View style={styles.clientList}>
            <ClientListPanel
              selectedId={openClientId}
              reloadKey={clientsReload}
              openProofFor={current?.name === "Clients" ? (current.params?.openProofFor as string | undefined) : undefined}
              openProofKey={current?.name === "Clients" ? (current.params?.tapped as number | undefined) : undefined}
              onOpen={openClient}
            />
          </View>
        ) : null}
        <View style={styles.page}>
          <Stack.Navigator screenOptions={{ headerStyle: { backgroundColor: themeBg("#0F172A") }, headerTintColor: themeText("#fff"), headerTitleStyle: headingFont(18) }}>
            <Stack.Screen name="TrainerTabs" component={TrainerTabs} options={{ headerShown: false }} />
            <Stack.Screen name="ClientDetail" component={ClientDetailScreen} options={{ title: "Client" }} />
            <Stack.Screen
              name="LiveWorkout"
              options={({ route }) => ({
                title: route.params.self ? "My workout" : `Live session · ${route.params.name.split(" ")[0]}`,
                headerBackTitle: "Back",
              })}
            >
              {({ route }) => (
                <LiveClientProvider clientId={route.params.clientId} sessionId={route.params.sessionId}>
                  <View style={{ flex: 1 }}>
                    <ExerciseLibraryScreen />
                    {/* Heart rate zones and the speedometer, over the workout (GRIZZ, 2026-11-25). */}
                    <LiveHeartRateLayer />
                  </View>
                </LiveClientProvider>
              )}
            </Stack.Screen>
            <Stack.Screen
              name="HeartRateLive"
              options={({ route }) => ({ title: `Heart rate · ${route.params.name.split(" ")[0]}`, headerBackTitle: "Back" })}
            >
              {({ route, navigation }) => (
                <LiveClientProvider clientId={route.params.clientId}>
                  <HeartRateSession mode={route.params.mode ?? "session"} zone={route.params.zone} inputs={route.params.inputs} onClose={() => navigation.goBack()} />
                </LiveClientProvider>
              )}
            </Stack.Screen>
            <Stack.Screen name="GroupLive" component={GroupLiveScreen} options={{ title: "Group live session", headerBackTitle: "Back" }} />
            <Stack.Screen name="Search" component={TrainerSearchScreen} options={{ title: "Search", headerBackTitle: "Back" }} />
            <Stack.Screen name="Inbox" component={InboxScreen} options={{ title: "Messages & notifications", headerBackTitle: "Back" }} />
            <Stack.Screen name="SuggestionBox" component={SuggestionBoxScreen} options={{ title: "Suggestion box", headerBackTitle: "Back" }} />
            <Stack.Screen name="TrainerProblems" component={TrainerProblemsScreen} options={{ title: "Problems", headerBackTitle: "Back" }} />
            <Stack.Screen name="Award" component={AwardScreen} options={{ title: "Trainer of the Half-Year", headerBackTitle: "Back" }} />
            <Stack.Screen name="AwardAdmin" component={AwardAdminScreen} options={{ title: "Trainer award", headerBackTitle: "Back" }} />
            <Stack.Screen name="Challenges" component={ChallengesScreen} options={{ title: "Monthly challenges", headerBackTitle: "Back" }} />
            <Stack.Screen name="BulkImport" component={BulkImportScreen} options={{ title: "Client history from a file", headerBackTitle: "Back" }} />
            <Stack.Screen name="VideoCheckIns" component={VideoCheckInsScreen} options={{ title: "Video check-ins", headerBackTitle: "Back" }} />
            <Stack.Screen name="Holidays" component={HolidaysScreen} options={{ title: "My holidays", headerBackTitle: "Back" }} />
            <Stack.Screen name="LiveSessions" component={LiveSessionsScreen} options={{ title: "Live sessions", headerBackTitle: "Back" }} />
            <Stack.Screen name="Billing" component={BillingScreen} options={{ title: "Billing", headerBackTitle: "Back" }} />
            <Stack.Screen name="SignUps" options={{ title: "Clients and sign-ups", headerBackTitle: "Back" }}>
              {({ navigation, route }) => (
                <ClientListPanel openProofFor={route.params?.openProofFor} onOpen={(clientId) => navigation.navigate("ClientDetail", { clientId })} />
              )}
            </Stack.Screen>
            <Stack.Screen
              name="ProgramBuilder"
              component={ProgramBuilderScreen}
              options={({ route }) => ({ title: route.params?.programId ? "Change program" : "Build a program", headerBackTitle: "Back" })}
            />
            <Stack.Screen
              name="TrainerGuide"
              component={TrainerGuideScreen}
              options={({ route }) => ({ title: trainerGuide(route.params.guideKey)?.title ?? "Guide", headerBackTitle: "Back" })}
            />
            <Stack.Screen name="CoachingGuides" component={CoachingGuidesScreen} options={{ title: "Coaching guides", headerBackTitle: "Back" }} />
            <Stack.Screen name="AppGuide" component={TrainerAppGuideScreen} options={{ title: "How to use the app", headerBackTitle: "Back" }} />
            <Stack.Screen name="Timers" options={{ title: "Timers", headerBackTitle: "Back" }}>
              {() => <TimersScreen />}
            </Stack.Screen>
            <Stack.Screen name="Stability" options={{ title: "Stability", headerBackTitle: "Back" }}>
              {({ route }) => <StabilityScreen role="trainer" initialArea={route.params?.area} />}
            </Stack.Screen>
          </Stack.Navigator>
        </View>
      </View>
      <VideoCheckInDayPopup who="trainer" />
      </SetupGuideProvider>
    </TrainerSideProvider>
  );
}

const styles = themedStyles({
  row: { flex: 1, flexDirection: "row" },
  clientList: { width: 360, borderRightWidth: 1, borderRightColor: "#1E293B" },
  page: { flex: 1 },
});
