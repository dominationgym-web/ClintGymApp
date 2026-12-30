import React, { useEffect } from "react";
import { Platform, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { WELCOME_SEEN_KEY } from "@/lib/welcome";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { tabIcon } from "@/navigation/tabIcon";
import { BRAND_GOLD } from "@/lib/brand";
import type { ClientStackParamList, ClientTabParamList } from "@/navigation/types";
import { useAuth } from "@/context/AuthContext";
import CheckInScreen from "@/screens/client/CheckInScreen";
import HabitsScreen from "@/screens/client/HabitsScreen";
import LifestyleResetScreen from "@/screens/client/LifestyleResetScreen";
import VideoUploadScreen from "@/screens/client/VideoUploadScreen";
import ExerciseLibraryScreen from "@/screens/client/ExerciseLibraryScreen";
import ClientProfileScreen from "@/screens/client/ClientProfileScreen";
import SectionScreen from "@/screens/client/SectionScreen";
import ClientSearchScreen from "@/screens/client/ClientSearchScreen";
import InboxScreen from "@/screens/InboxScreen";
import SuggestionBoxScreen from "@/screens/SuggestionBoxScreen";
import ClientWelcomeScreen from "@/screens/client/ClientWelcomeScreen";
import { ClientAppGuideScreen } from "@/screens/AppGuideScreen";
import StabilityScreen from "@/screens/client/StabilityScreen";
import RecoveryScreen from "@/screens/client/RecoveryScreen";
import TimersScreen from "@/screens/TimersScreen";
import HeartRateZonesScreen from "@/screens/client/HeartRateZonesScreen";
import HeartRateScreen from "@/screens/client/HeartRateScreen";
import VideoCheckInScreen from "@/screens/client/VideoCheckInScreen";
import MySessionsScreen from "@/screens/client/MySessionsScreen";
import SectionsMenuButton from "@/components/SectionsMenuButton";
import { findSection } from "@/lib/sections";
import DailyStartPopup from "@/components/DailyStartPopup";
import HealthSyncOnOpen from "@/components/HealthSyncOnOpen";
import VideoCheckInDayPopup from "@/components/VideoCheckInDayPopup";
import AiConsentPopup from "@/components/AiConsentPopup";
import HelpSettingsScreen from "@/screens/client/HelpSettingsScreen";
import NotificationSettingsScreen from "@/screens/client/NotificationSettingsScreen";
import { groupsOff, loadNotificationPrefs, type NotificationGroup } from "@/lib/notificationPrefs";
import { cancelRemindersForGroups } from "@/lib/notifications";
import { useClientWideScreen } from "@/hooks/useWideScreen";
import ClientSidebar from "@/components/ClientSidebar";
import MyWeekScreen from "@/screens/client/laptop/MyWeekScreen";
import LiftsScreen from "@/screens/client/laptop/LiftsScreen";
import BodyScreen from "@/screens/client/laptop/BodyScreen";
import FoodScreen from "@/screens/client/laptop/FoodScreen";
import { themeBg, themeBorder, themeText, themedStyles } from "@/lib/theme";
import { headingFont } from "@/lib/fonts";

const Tab = createBottomTabNavigator<ClientTabParamList>();
const Stack = createNativeStackNavigator<ClientStackParamList>();

// On a laptop the phone pages sit in a phone-width column in the middle of
// the page, so they look as they do on a phone.
function PhoneColumn({ children }: { children: React.ReactNode }) {
  return (
    <View style={styles.columnPage}>
      <View style={styles.column}>{children}</View>
    </View>
  );
}
const phoneColumn = ({ children }: { children: React.ReactNode }) => <PhoneColumn>{children}</PhoneColumn>;
const fullWidth = ({ children }: { children: React.ReactNode }) => <>{children}</>;

// The coach's welcome opens once, the first time a new client is in the app
// (it used to come before sign-up; critique, 2026-11-04). Not on the laptop
// website, and not for 1 on 1 clients, who only use the app for sessions.
function useWelcomeOnce(show: boolean) {
  const navigation = useNavigation<NativeStackNavigationProp<ClientStackParamList>>();
  useEffect(() => {
    if (!show || Platform.OS === "web") return;
    AsyncStorage.getItem(WELCOME_SEEN_KEY)
      .then((seen) => {
        if (seen != null) return;
        AsyncStorage.setItem(WELCOME_SEEN_KEY, "1").catch(() => {});
        navigation.navigate("Welcome");
      })
      .catch(() => undefined);
  }, [show, navigation]);
}

// Nutrition as its own tab (critique, 2026-11-04: it was buried in the ☰ menu).
// The same page the menu opened, with all its headings.
function NutritionTab(props: object) {
  const p = props as React.ComponentProps<typeof SectionScreen>;
  return <SectionScreen {...p} route={{ ...p.route, params: { sectionKey: "nutrition" } }} />;
}

function ClientTabs() {
  const { client } = useAuth();
  useWelcomeOnce(!!client && !client.live_only);
  // Laptop view (GRIZZ, 2026-10-27): the sidebar replaces the bottom tabs and
  // the ☰ menu, and four fuller pages come first.
  const wide = useClientWideScreen();
  // Live client only (GRIZZ, 2026-10-31): in-person sessions, Profile and the
  // ☰ menu (nutrition, meal plans, timers...), no programming or habits. The
  // check-in is there but is their choice: no reminders.
  const live = !!client?.live_only;
  return (
    <Tab.Navigator
      // Back goes to the tab you were on before, one at a time (GRIZZ, 2026-11-01).
      backBehavior="history"
      tabBar={wide ? () => null : undefined}
      screenLayout={wide ? phoneColumn : undefined}
      screenOptions={{
        headerStyle: { backgroundColor: themeBg("#0F172A") },
        headerTintColor: themeText("#fff"),
        headerTitleStyle: headingFont(18),
        headerRight: wide ? undefined : () => <SectionsMenuButton />,
        tabBarStyle: { backgroundColor: themeBg("#0F172A"), borderTopColor: themeBorder("#1E293B") },
        // So the typing box sits right on the keyboard, not above the tab bar.
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: themeText(BRAND_GOLD),
        tabBarInactiveTintColor: themeText("#64748B"),
      }}
    >
      {/* 4 tabs, or 5 with the Reset (app-flow review C1, 2026-10-18): Training sits next
          to Check-in, and form videos are filmed from the set log (Profile keeps the list). */}
      {live && <Tab.Screen name="Sessions" component={MySessionsScreen} options={{ title: "My sessions", tabBarIcon: tabIcon("people") }} />}
      {wide && live && (
        <Tab.Screen name="Food" component={FoodScreen} options={{ title: "Nutrition & diet", headerShown: false }} layout={fullWidth} />
      )}
      {wide && !live && (
        <>
          <Tab.Screen name="MyWeek" component={MyWeekScreen} options={{ title: "My week", headerShown: false }} layout={fullWidth} />
          <Tab.Screen name="Lifts" component={LiftsScreen} options={{ title: "Weights lifted", headerShown: false }} layout={fullWidth} />
          <Tab.Screen name="Body" component={BodyScreen} options={{ title: "Body & weight", headerShown: false }} layout={fullWidth} />
          <Tab.Screen name="Food" component={FoodScreen} options={{ title: "Nutrition & diet", headerShown: false }} layout={fullWidth} />
        </>
      )}
      {/* A live client may check in when they choose (GRIZZ, 2026-10-31): no reminders, but the trainer sees their energy and injuries. */}
      <Tab.Screen name="CheckIn" component={CheckInScreen} options={{ title: "Today", tabBarIcon: tabIcon("today") }} />
      {!live && (
        <>
          <Tab.Screen name="Exercises" component={ExerciseLibraryScreen} options={{ title: "Training", tabBarIcon: tabIcon("barbell") }} />
          {!wide && <Tab.Screen name="Nutrition" component={NutritionTab} options={{ title: "Nutrition", tabBarIcon: tabIcon("restaurant") }} />}
          <Tab.Screen name="Habits" component={HabitsScreen} options={{ title: "Habits", tabBarIcon: tabIcon("flame") }} />
        </>
      )}
      {/* A live client sees training only when the trainer switches on their video library (GRIZZ, 2026-10-31). */}
      {live && client?.library_access && (
        <Tab.Screen name="Exercises" component={ExerciseLibraryScreen} options={{ title: "Training", tabBarIcon: tabIcon("barbell") }} />
      )}
      {!live && client?.lifestyle_reset_started_at && (
        <Tab.Screen name="Reset" component={LifestyleResetScreen} options={{ title: "Reset", tabBarIcon: tabIcon("leaf") }} />
      )}
      <Tab.Screen name="Profile" component={ClientProfileScreen} options={{ title: "Profile", tabBarIcon: tabIcon("person-circle") }} />
    </Tab.Navigator>
  );
}

// The tabs sit inside a stack so the header menu can open a section page on
// top of them, with a back button to return to the tab you were on.
// Brings the client's notification settings onto this phone on open (a new
// phone has none yet), and clears any reminder scheduled meanwhile for a
// group they've switched off.
function useNotificationPrefsSync() {
  const { client } = useAuth();
  const clientId = client?.id;
  const live = !!client?.live_only;
  useEffect(() => {
    if (!clientId) return;
    loadNotificationPrefs(clientId)
      // A live client gets none of the online reminders (0169).
      .then((prefs) => cancelRemindersForGroups(live ? [...new Set([...groupsOff(prefs), ...LIVE_ONLY_OFF])] : groupsOff(prefs)))
      .catch(() => undefined);
  }, [clientId, live]);
}

const LIVE_ONLY_OFF: NotificationGroup[] = ["checkin_reminders", "training", "habits", "progress"];

export default function ClientNavigator() {
  useNotificationPrefsSync();
  const wide = useClientWideScreen();
  const { client } = useAuth();
  const live = !!client?.live_only;
  return (
    <>
      {live ? null : <DailyStartPopup />}
      {live ? null : <HealthSyncOnOpen />}
      <View style={styles.row}>
        {wide ? <ClientSidebar /> : null}
        <View style={styles.page}>
          <Stack.Navigator screenOptions={{ headerStyle: { backgroundColor: themeBg("#0F172A") }, headerTintColor: themeText("#fff"), headerTitleStyle: headingFont(18) }} screenLayout={wide ? phoneColumn : undefined}>
            <Stack.Screen name="ClientTabs" component={ClientTabs} options={{ headerShown: false }} layout={fullWidth} />
            <Stack.Screen
              name="Section"
              component={SectionScreen}
              options={({ route }) => ({ title: findSection(route.params.sectionKey)?.title ?? "", headerBackTitle: "Back" })}
            />
            <Stack.Screen name="Search" component={ClientSearchScreen} options={{ title: "Search", headerBackTitle: "Back" }} />
            <Stack.Screen name="Inbox" component={InboxScreen} options={{ title: "Messages & notifications", headerBackTitle: "Back" }} />
            <Stack.Screen name="SuggestionBox" component={SuggestionBoxScreen} options={{ title: "Suggestion box", headerBackTitle: "Back" }} />
            <Stack.Screen name="Welcome" component={ClientWelcomeScreen} options={{ title: "Welcome", headerBackTitle: "Back" }} />
            <Stack.Screen name="AppGuide" component={ClientAppGuideScreen} options={{ title: "How to use the app", headerBackTitle: "Back" }} />
            <Stack.Screen name="Stability" component={StabilityScreen} options={{ title: "Stability", headerBackTitle: "Back" }} />
            <Stack.Screen name="Recovery" component={RecoveryScreen} options={{ title: "Recovery", headerBackTitle: "Back" }} />
            <Stack.Screen name="HeartRateZones" component={HeartRateZonesScreen} options={{ title: "Heart rate zones", headerBackTitle: "Back" }} />
            <Stack.Screen name="HeartRate" component={HeartRateScreen} options={{ title: "Heart rate", headerBackTitle: "Back" }} />
            <Stack.Screen name="VideoCheckIn" component={VideoCheckInScreen} options={{ title: "Video check-in", headerBackTitle: "Back" }} />
            <Stack.Screen name="MySessions" component={MySessionsScreen} options={{ title: "My sessions", headerBackTitle: "Back" }} />
            <Stack.Screen name="NotificationSettings" component={NotificationSettingsScreen} options={{ title: "Notifications", headerBackTitle: "Back" }} />
            <Stack.Screen name="HelpSettings" component={HelpSettingsScreen} options={{ title: "Help & settings", headerBackTitle: "Back" }} />
            <Stack.Screen name="FormVideos" component={VideoUploadScreen} options={{ title: "Form videos", headerBackTitle: "Back" }} />
            <Stack.Screen name="Timers" options={{ title: "Timers", headerBackTitle: "Back" }}>
              {({ route }) => <TimersScreen initialTab={route.params?.tab} />}
            </Stack.Screen>
          </Stack.Navigator>
        </View>
      </View>
      <VideoCheckInDayPopup who="client" />
      <AiConsentPopup />
    </>
  );
}

const styles = themedStyles({
  row: { flex: 1, flexDirection: "row", backgroundColor: "#020617" },
  page: { flex: 1 },
  columnPage: { flex: 1, backgroundColor: "#020617", alignItems: "center" },
  column: { flex: 1, width: "100%", maxWidth: 720, backgroundColor: "#0F172A" },
});
