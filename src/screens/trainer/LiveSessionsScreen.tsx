import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AwardTrainerCard from "@/components/award/AwardTrainerCard";
import { ActivityIndicator, Alert, Linking, Modal, PanResponder, RefreshControl, Share, Switch, Text, View } from "react-native";
import Pressable from "@/components/Pressable";
import { ScrollView } from "@/components/ScrollView";
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import TextInput from "@/components/TextInput";
import TimeInput from "@/components/TimeInput";
import KeyboardSafe from "@/components/KeyboardSafe";
import ScreenTabBar, { type ScreenTab } from "@/components/ScreenTabBar";
import SessionMonthCalendar from "@/components/sessions/SessionMonthCalendar";
import SessionActionsModal from "@/components/sessions/SessionActionsModal";
import { refreshCalendarWidget } from "@/lib/calendarWidgetSync";
import { fetchPaged } from "@/lib/paged";
import ClientContractFold from "@/components/sessions/ClientContractFold";
import SessionPlanEditor from "@/components/sessions/SessionPlanEditor";
import ContractEditor from "@/components/sessions/ContractEditor";
import CalendarImportModal from "@/components/sessions/CalendarImportModal";
import { onGuideOpen, takeGuideOpen } from "@/lib/setupGuide";
import SessionInvoiceView from "@/components/sessions/SessionInvoiceView";
import ChangeInvoice from "@/components/sessions/ChangeInvoice";
import { isStoppedDraft } from "@/lib/stoppedInvoices";
import { maybeStopped } from "@/lib/stoppedClients";
import MaybeStoppedCard from "@/components/sessions/MaybeStoppedCard";
import { invoiceSum, rundownRows, sumRows } from "@/lib/invoiceRundown";
import { useInvoiceRundown } from "@/lib/invoiceRundownQuery";
import SessionTimeChips from "@/components/sessions/SessionTimeChips";
import { ForecastStrip, LossesCard, TodayMoneyCard, WeekMoneyModal } from "@/components/sessions/SessionEarnings";
import { TimeOffSection } from "@/components/sessions/BlockTimeModal";
import { useTimeOff } from "@/hooks/useTimeOff";
import { asHolidays } from "@/lib/holidays";
import { isTimeOff } from "@/lib/timeOff";
import { coachCancelled, dayLost, daysCancelled } from "@/lib/sessionEarnings";
import { diaryKey, diaryNames, regularFromCalendar, splitNames, usualGroups } from "@/lib/calendarRegular";
import DiaryPeople from "@/components/sessions/DiaryPeople";
import PairsSection from "@/components/sessions/PairsSection";
import { firstName, invoicePair, invoiceSide, invoiceTitle, pairOf, pairPayer, pairSides, pairTitle } from "@/lib/sessionPairs";
import CatchUpRows from "@/components/sessions/CatchUpRows";
import { CATCH_UP_LOOKBACK_DAYS, isCatchUpOwed } from "@/lib/catchUpGroups";
import { useCatchUpsOwed } from "@/lib/catchUpsOwedQuery";
import PublicHolidayCheck from "@/components/sessions/PublicHolidayCheck";
import { catchUpCharge, type CatchUpCharge } from "@/lib/catchUpPrice";
import AddDiaryPersonModal from "@/components/sessions/AddDiaryPersonModal";
import AwayModal, { awayOf, awaySpan, holdOf, type AwayWho } from "@/components/sessions/AwayModal";
import HoldButton from "@/components/sessions/HoldButton";
import StopTrainingModal, { stopOf } from "@/components/sessions/StopTrainingModal";
import SlotChoiceModal from "@/components/sessions/SlotChoiceModal";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";
import { BRAND_GOLD } from "@/lib/brand";
import { money } from "@/lib/billing";
import { phoneTimeZone, whatsappDigits } from "@/lib/videoCheckins";
import { eftRows } from "@/lib/trainers";
import {
  AGREEMENT_TEMPLATE,
  AGREEMENT_WORDS,
  DEFAULT_CONTRACT,
  buildAgreement,
  contractChoices,
  sameContract,
  type ContractChoices,
  awayTag,
  BILLINGS,
  KIND_STYLE,
  SESSION_LENGTHS,
  agreementCurrent,
  atTime,
  cleanTime,
  clockLabel,
  dayKey,
  dayLabel,
  fillAgreement,
  isAway,
  allOut,
  needsSorting,
  dayRows,
  freedSlot,
  groupFees,
  invoiceText,
  kindDetail,
  monthLabel,
  monthStart,
  noticeHours,
  jointLines,
  outLabel,
  withoutReplaced,
  jointName,
  openSlots,
  policyLabel,
  regularLabel,
  sessionKind,
  sessionMoney,
  shiftMonth,
} from "@/lib/liveSessions";
import type { TrainerStackParamList } from "@/navigation/types";
import type { BillingCurrency, ClientAway, ClientStop, LiveRepeat, LiveSession, SessionAgreement, SessionInvoice, SessionPair, SessionPlan, SessionSettings } from "@/types/database";
import { themeBg, themeText, themedStyles } from "@/lib/theme";
import { CatchUpTag } from "@/components/sessions/CatchUpTag";
import { useStepBack } from "@/hooks/useStepBack";
import SafeBottom from "@/components/SafeBottom";
import { toast } from "@/lib/toast";

// Setup opened by itself once this app start (see load).
let setupOpened = false;

export type LiveTab = "todo" | "calendar" | "clients" | "invoices" | "setup";
type Tab = LiveTab;
type ClientInfo = { id: string; name: string; phone: string | null; email: string | null; live_only?: boolean; one_on_one?: boolean };

// In-person session booking (0168, GRIZZ 2026-10-31). Five tabs instead of
// one long page: what needs the trainer now, the month calendar, each
// client's deal, the month's invoices, and the trainer's normal fee and rule.
// On the trainer's 1 on 1 side (GRIZZ, 2026-11-01) each of these is its own
// bottom tab: `only` shows that one page with no top tab bar.
export default function LiveSessionsScreen({ only }: { only?: Tab } = {}) {
  const { trainer } = useAuth();
  const navigation = useNavigation<NativeStackNavigationProp<TrainerStackParamList>>();
  const route = useRoute<RouteProp<TrainerStackParamList, "LiveSessions">>();
  const [tab, setTab] = useState<Tab>(only ?? route.params?.tab ?? "todo");
  const [settings, setSettings] = useState<SessionSettings | null>(null);
  const [plans, setPlans] = useState<SessionPlan[]>([]);
  const [signed, setSigned] = useState<Record<string, SessionAgreement>>({});
  const [clients, setClients] = useState<ClientInfo[]>([]);
  const [sessions, setSessions] = useState<LiveSession[]>([]);
  const [drafts, setDrafts] = useState<SessionInvoice[]>([]);
  const [month, setMonth] = useState(monthStart(new Date()));
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [open, setOpen] = useState<LiveSession | null>(null);
  const [weekMoney, setWeekMoney] = useState(false);
  // A cancelled session whose catch-up is being booked on the Calendar tab.
  const [makeup, setMakeup] = useState<LiveSession | null>(null);
  // An Available gap tapped on Today: open Book a session on the calendar at that time.
  const [bookAt, setBookAt] = useState<string | null>(null);
  // Clients marked away (0184) and whose Away calendar is open.
  const [aways, setAways] = useState<ClientAway[]>([]);
  const [awayFor, setAwayFor] = useState<AwayWho | null>(null);
  // Clients who stopped training (0207) and whose Stopped sheet is open.
  const [stops, setStops] = useState<ClientStop[]>([]);
  const [stopFor, setStopFor] = useState<AwayWho | null>(null);
  const [repeats, setRepeats] = useState<LiveRepeat[]>([]);
  // Pairs who train together (0224).
  const [pairs, setPairs] = useState<SessionPair[]>([]);

  useEffect(() => {
    if (!only && route.params?.tab) setTab(route.params.tab);
  }, [only, route.params?.tab]);
  // A tap on a name on the home-screen calendar widget (0214), or on a
  // notification about a session (GRIZZ, 2026-12-05): open that session's
  // sheet once the sessions have loaded. A session outside the loaded months
  // is fetched on its own.
  const params = route.params as { openSession?: string; focus?: "catchUps"; tapped?: number } | undefined;
  const widgetSession = params?.openSession;
  useEffect(() => {
    if (!widgetSession || loading) return;
    navigation.setParams({ openSession: undefined } as never);
    const show = (s: LiveSession) => {
      setTab(only ?? "todo");
      setOpen(s);
    };
    const s = sessions.find((x) => x.id === widgetSession);
    if (s) show(s);
    else
      supabase
        .from("live_sessions")
        .select("*")
        .eq("id", widgetSession)
        .maybeSingle()
        .then(({ data }) => data && show(data as LiveSession));
  }, [widgetSession, loading, sessions, navigation, only]);
  // "Find a gap for 3 catch-ups": scroll Today down to the catch-ups.
  const scrollRef = useRef<React.ElementRef<typeof ScrollView>>(null);
  const catchUpsY = useRef<number | null>(null);
  const focus = params?.focus;
  useEffect(() => {
    if (focus !== "catchUps" || loading) return;
    navigation.setParams({ focus: undefined } as never);
    setTab(only ?? "todo");
    // After the page has laid out.
    setTimeout(() => {
      if (catchUpsY.current != null) scrollRef.current?.scrollTo({ y: Math.max(0, catchUpsY.current - 12), animated: true });
    }, 350);
  }, [focus, loading, navigation, only, params?.tapped]);
  // Back on the tab's own page each time the trainer comes to the tab.
  useFocusEffect(
    useCallback(() => {
      if (only) setTab(only);
    }, [only])
  );
  // The setup guide's "Show me" opens Setup on the Today tab (GRIZZ, 2026-11-10).
  useEffect(() => {
    if (only !== "todo") return;
    const take = () => takeGuideOpen("setup") && setTab("setup");
    take();
    return onGuideOpen(take);
  }, [only]);
  // On a 1 on 1 tab, Back from an inside page (e.g. Setup) goes to the tab's own page first.
  useStepBack(!!only && tab !== only, () => only && setTab(only));

  const load = useCallback(async () => {
    if (!trainer) return;
    const from = new Date(Math.min(new Date(`${shiftMonth(month, -1)}T00:00:00`).getTime(), Date.now() - CATCH_UP_LOOKBACK_DAYS * 86400000)).toISOString();
    const to = new Date(`${shiftMonth(month, 2)}T00:00:00`).toISOString();
    const [s, p, a, c, ls, d, aw, st, pr, rp] = await Promise.all([
      supabase.from("session_settings").select("*").eq("trainer_id", trainer.id).maybeSingle(),
      supabase.from("session_plans").select("*").eq("trainer_id", trainer.id),
      supabase.from("session_agreements").select("*").eq("trainer_id", trainer.id).order("signed_at", { ascending: false }),
      supabase.from("clients").select("id, name, phone, email, live_only, one_on_one").eq("trainer_id", trainer.id).neq("id", trainer.id).is("archived_at", null).order("name"),
      // Paged: months of weekly sessions can be over 1000 rows (0240).
      fetchPaged<LiveSession>((a, b) =>
        supabase.from("live_sessions").select("*").eq("trainer_id", trainer.id).gte("starts_at", from).lt("starts_at", to).order("starts_at").order("id").range(a, b)
      ),
      supabase.from("session_invoices").select("*").eq("trainer_id", trainer.id).eq("status", "draft").order("month"),
      supabase.from("client_away").select("*").eq("trainer_id", trainer.id).is("ended_at", null).gt("until_at", new Date().toISOString()),
      supabase.from("client_stops").select("*").eq("trainer_id", trainer.id).is("undone_at", null),
      supabase.from("session_pairs").select("*").eq("trainer_id", trainer.id).is("ended_at", null).order("created_at"),
      fetchPaged<LiveRepeat>((a, b) =>
        supabase.from("live_repeats").select("id, trainer_id, client_id, guest_name, ended_at, updated_at").eq("trainer_id", trainer.id).order("id").range(a, b)
      ),
    ]);
    setSettings(s.data ?? null);
    // A new trainer lands on 1 on 1 with Setup open, so they never have to
    // look for it (GRIZZ, 2026-11-06). Once per app start until it's saved.
    if (only === "todo" && !s.data && !setupOpened) {
      setupOpened = true;
      setTab("setup");
    }
    setPlans(p.data ?? []);
    const latest: Record<string, SessionAgreement> = {};
    for (const row of a.data ?? []) if (!latest[row.client_id]) latest[row.client_id] = row;
    setSigned(latest);
    setClients((c.data ?? []) as ClientInfo[]);
    setSessions(ls.data ?? []);
    setDrafts(d.data ?? []);
    setAways((aw.data ?? []) as ClientAway[]);
    setStops((st.data ?? []) as ClientStop[]);
    setPairs((pr.data ?? []) as SessionPair[]);
    setRepeats(rp.data ?? []);
    setLoading(false);
    // The home-screen calendar widget shows the same sessions (0214).
    refreshCalendarWidget();
  }, [trainer, month, only]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const byId = useMemo(() => Object.fromEntries(clients.map((c) => [c.id, c])), [clients]);
  const planOf = useMemo(() => Object.fromEntries(plans.map((p) => [p.client_id, p])), [plans]);
  const now = new Date();
  const todo = sessions.filter((s) => needsSorting(s, now));
  // Cleared by the trainer for these terms: no signature needed (0191, GRIZZ 2026-11-04).
  const unsigned = plans.filter((p) => p.active && !agreementCurrent(signed[p.client_id], p) && !agreementCurrent(p.agreement_cleared, p));
  const catchUps = sessions.filter(isCatchUpOwed);
  // Weekly times all off but their name or invoice is still here (GRIZZ, 2026-12-29).
  const gone = maybeStopped(repeats, sessions, stops, drafts, now).flatMap((p) => {
    if (!p.who.clientId) return [p];
    const c = byId[p.who.clientId];
    return c ? [{ ...p, who: { ...p.who, name: c.name } }] : [];
  });

  const tabs: ScreenTab<Tab>[] = [
    { key: "todo", label: only ? "Today" : "To do", icon: "checkbox", dot: todo.length || catchUps.length ? "#F59E0B" : null },
    { key: "calendar", label: "Calendar", icon: "calendar" },
    { key: "clients", label: "Clients", icon: "people" },
    { key: "invoices", label: "Invoices", icon: "receipt", dot: drafts.length ? "#F59E0B" : null },
    { key: "setup", label: "Setup", icon: "settings", dot: settings ? null : "#F59E0B" },
  ];

  const moneyCard = settings ? <TodayMoneyCard sessions={sessions} currency={settings.currency} onWeek={() => setWeekMoney(true)} /> : null;

  // An app client's name, or the name a diary-only session carries (0174).
  const who = (s: Pick<LiveSession, "client_id" | "guest_name">) => (s.client_id ? byId[s.client_id]?.name : s.guest_name) ?? "Client";

  return (
    <View style={styles.container}>
      {only ? null : <ScreenTabBar tabs={tabs} current={tab} onChange={setTab} position="top" />}
      {loading ? (
        <ActivityIndicator color={themeText(BRAND_GOLD)} style={{ marginTop: 24 }} />
      ) : (
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={themeText(BRAND_GOLD)} />}
        >
          {only && tab !== only ? (
            <Pressable onPress={() => setTab(only)} hitSlop={10}>
              <Text style={[styles.back, { marginBottom: 12 }]}>‹ Back to {tabs.find((t) => t.key === only)?.label ?? "the list"}</Text>
            </Pressable>
          ) : null}
          {!settings && tab !== "setup" ? (
            <Pressable style={styles.notice} onPress={() => setTab("setup")}>
              <Text style={styles.noticeText}>Start under Setup: your normal fee and cancellation rule. Then set up each client under Clients.</Text>
            </Pressable>
          ) : null}
          {tab === "todo" && only === "todo" && <AwardTrainerCard />}
          {tab !== "setup" ? <MaybeStoppedCard people={gone} quiet={!!open || !!stopFor || !!awayFor} onYes={setStopFor} /> : null}
          {/* Working on the public holidays? Asked before the invoices (GRIZZ, 2026-11-25). */}
          {(tab === "todo" || tab === "invoices") && settings ? <PublicHolidayCheck sessions={sessions} drafts={drafts} name={who} onChanged={load} startOpen={tab === "invoices"} key={tab} /> : null}
          {tab === "todo" && (
            <ToDo
              todo={todo}
              day={dayRows(sessions, dayKey(now), settings, now)}
              onBookAt={(t) => {
                setBookAt(t);
                setTab("calendar");
              }}
              catchUps={catchUps}
              planOf={planOf}
              currency={settings?.currency ?? "ZAR"}
              onCatchUp={(s) => {
                setMakeup(s);
                setTab("calendar");
              }}
              drafts={drafts.length}
              name={who}
              onOpen={setOpen}
              onGo={setTab}
              onChanged={load}
              onCatchUpsY={(y) => (catchUpsY.current = y)}
            />
          )}
          {/* Money under the day's sessions (critique, 2026-11-04): the trainer opens
              the app to see who's next. Earnings, then the predicted week and month
              (GRIZZ, 2026-11-01), then what cancellations cost (2026-11-02). */}
          {tab === "todo" && settings ? (
            <View style={{ marginTop: 24 }}>
              <Text style={styles.sectionTitle}>Money</Text>
              {moneyCard}
              <ForecastStrip sessions={sessions} currency={settings.currency} />
              <LossesCard sessions={sessions} currency={settings.currency} name={who} onOpen={setOpen} />
            </View>
          ) : null}
          {/* Last on Today: any client can be booked and tracked without signing
              (GRIZZ, 2026-11-04). One line each, with Send and Clear. */}
          {tab === "todo" ? <NotSigned unsigned={unsigned} name={who} onChanged={load} /> : null}
          {tab === "calendar" && (
            <CalendarTab
              month={month}
              onMonth={setMonth}
              sessions={sessions}
              clients={clients}
              plans={plans}
              settings={settings}
              name={who}
              makeup={makeup}
              onMakeupDone={() => setMakeup(null)}
              onMakeup={setMakeup}
              catchUps={catchUps}
              bookAt={bookAt}
              onBookAtDone={() => setBookAt(null)}
              onOpen={setOpen}
              onChanged={load}
            />
          )}
          {tab === "clients" && (
            <ClientsTab
              clients={clients}
              planOf={planOf}
              signed={signed}
              settings={settings}
              onChanged={load}
              oneOnOne={!!only}
              sessions={sessions}
              aways={aways}
              onAway={setAwayFor}
              stops={stops}
              onStop={setStopFor}
              pairs={pairs}
              onOpenPage={(clientId) => navigation.navigate("ClientDetail", { clientId })}
            />
          )}
          {tab === "invoices" && <InvoicesTab plans={plans} drafts={drafts} byId={byId} sessions={sessions} pairs={pairs} stops={stops} onChanged={load} />}
          {tab === "setup" && <SetupTab settings={settings} onSaved={setSettings} />}
        </ScrollView>
      )}
      <WeekMoneyModal
        visible={weekMoney}
        sessions={sessions}
        currency={settings?.currency ?? "ZAR"}
        name={who}
        onClose={() => setWeekMoney(false)}
      />
      <SessionActionsModal
        session={open}
        clientName={open ? who(open) : ""}
        clientPhone={open ? byId[open.client_id ?? ""]?.phone ?? null : null}
        policy={(open && planOf[open.client_id ?? ""]?.policy) || settings?.policy || "24h"}
        settings={settings}
        sessions={sessions}
        clients={clients}
        partners={open ? withoutReplaced(sessions.filter((x) => x.starts_at === open.starts_at && x.status !== "removed")).filter((x) => x.id !== open.id) : []}
        owed={catchUps}
        nameOf={who}
        onSwitch={setOpen}
        onStartLive={(group) => {
          const first = group[0];
          setOpen(null);
          if (group.length === 1) navigation.navigate("LiveWorkout", { clientId: first.client_id!, name: who(first), sessionId: first.id });
          else navigation.navigate("GroupLive", { clientIds: group.map((s) => s.client_id!), sessionIds: group.map((s) => s.id) });
        }}
        onAway={() => {
          if (!open) return;
          setAwayFor({ clientId: open.client_id, name: who(open) });
          setOpen(null);
        }}
        onStopped={() => {
          if (!open) return;
          setStopFor({ clientId: open.client_id, name: who(open) });
          setOpen(null);
        }}
        onClose={() => setOpen(null)}
        onChanged={load}
      />
      <StopTrainingModal
        visible={!!stopFor}
        who={stopFor}
        sessions={sessions}
        stop={stopFor ? stopOf(stops, stopFor) : null}
        onClose={() => setStopFor(null)}
        onDone={() => {
          setStopFor(null);
          load();
        }}
      />
      <AwayModal
        visible={!!awayFor}
        who={awayFor}
        sessions={sessions}
        away={awayFor ? awayOf(aways, awayFor) : null}
        onClose={() => setAwayFor(null)}
        onDone={() => {
          setAwayFor(null);
          load();
        }}
      />
    </View>
  );
}

function SessionLine({
  s: first,
  name: given,
  onOpen,
  showDay,
  others: othersIn = [],
  nameOf,
}: {
  s: LiveSession;
  name: string;
  onOpen: (s: LiveSession) => void;
  showDay?: boolean;
  /** The rest of a joint session (same time). */
  others?: LiveSession[];
  nameOf?: (s: LiveSession) => string;
}) {
  // Someone out of a slot (away, cancelled, no-show) while someone else
  // trains in it (GRIZZ 2026-11-16: "Dan's name goes 1st with C U attached
  // and Steve's name below has away"; then Luanne moved into Jordan's
  // cancelled 09:10): the people training lead the line with only their
  // names, and whoever is out sits underneath in red.
  const all = [first, ...othersIn];
  const isOut = (x: LiveSession) => x.status === "cancelled" || x.status === "no_show";
  const here = all.filter((x) => !isOut(x));
  const gone = all.filter(isOut);
  const mixed = here.length > 0 && gone.length > 0;
  const s = mixed ? here[0] : first;
  const others = mixed ? [...here.slice(1), ...gone] : othersIn;
  const firstName = (x: LiveSession) => (nameOf ? nameOf(x) : "").split(" ")[0];
  const name = mixed && nameOf ? here.map(firstName).join(" & ") + (here.length > 1 ? " 👥" : "") : given;
  const kind = sessionKind(s);
  const style = KIND_STYLE[kind];
  const detail = (x: LiveSession) => {
    if (isAway(x)) return awayTag(x);
    const k = sessionKind(x);
    return `${KIND_STYLE[k].icon} ${kindDetail(k, x.cancelled_at ? noticeHours(x.starts_at, x.cancelled_at) : null, {
      clientOk: !!x.client_confirmed_at,
      disputed: !!x.client_disputed_at,
      catchUp: !!x.makeup_for,
      catchUpBooked: !!x.makeup_session_id,
    })}`;
  };
  // A joint session where people differ (one cancelled): a line per person.
  const each = others.length && others.some((o) => sessionKind(o) !== kind) ? [s, ...others] : null;
  return (
    <Pressable style={[styles.row, { borderLeftColor: themeBg(style.colour) }]} onPress={() => onOpen(s)}>
      <Text style={styles.rowTitle}>
        {clockLabel(s.starts_at)} · {name}
        {showDay ? ` · ${dayLabel(s.starts_at)}` : ""}
        {s.repeat_id ? " 🔁" : ""}
        {(mixed ? here : all).some((x) => x.makeup_for) ? "  " : ""}
        <CatchUpTag show={(mixed ? here : all).some((x) => x.makeup_for)} />
      </Text>
      {each ? (
        each.map((x) => (
          <Text key={x.id} style={[styles.rowKind, { color: themeText(mixed && isOut(x) ? "#EF4444" : KIND_STYLE[sessionKind(x)].colour) }, mixed && isOut(x) && { fontWeight: "700" }]}>
            {firstName(x)}: {mixed && isOut(x) ? outLabel(x) : x.makeup_for ? `🔁 Catch-up · ${detail(x).replace(/^• /, "")}` : detail(x)}
          </Text>
        ))
      ) : (
        <Text style={[styles.rowKind, { color: themeText(style.colour) }]}>{detail(s)}</Text>
      )}
    </Pressable>
  );
}

// A slot the coach cancelled, one by one, blocked out or on holiday: blue with
// what it was worth (GRIZZ, 2026-12-22: "blacked out in blue, all the sessions
// he cancelled"). Still to come and not in time off, it's free to book.
function CoachOffLine({
  l,
  name,
  currency,
  onPress,
  free,
}: {
  l: { s: LiveSession; with: LiveSession[] };
  name: string;
  currency: BillingCurrency;
  onPress: () => void;
  free: boolean;
}) {
  const people = [l.s, ...l.with];
  const worth = people.reduce((n, x) => n + (Number(x.fee) || 0), 0);
  const after = [...new Set(people.map((x) => outLabel(x).replace(/^cancelled(, )?/, "")).filter(Boolean))].join(" / ");
  return (
    <Pressable style={[styles.row, styles.coachOffRow]} onPress={onPress}>
      <View style={styles.coachOffTop}>
        <Text style={[styles.coachOffText, { flexShrink: 1 }]}>
          {clockLabel(l.s.starts_at)} · {name}
          {l.s.repeat_id ? " 🔁" : ""}
        </Text>
        {worth ? <Text style={styles.coachOffText}>{sessionMoney(worth, currency)}</Text> : null}
      </View>
      <Text style={styles.coachOffMeta}>
        You cancelled{after ? ` · ${after}` : ""}
        {free ? " · free to book" : ""}
      </Text>
    </Pressable>
  );
}

// The day's lump sum: what the sessions the coach cancelled were worth.
function DayLostCard({ sessions, currency }: { sessions: LiveSession[]; currency: BillingCurrency }) {
  const t = dayLost(sessions);
  if (!t.count) return null;
  return (
    <View style={[styles.row, styles.coachOffRow, styles.dayLost]}>
      <View style={styles.coachOffTop}>
        <Text style={styles.dayLostTitle}>Money lost this day</Text>
        <Text style={styles.dayLostBig}>{sessionMoney(t.total, currency)}</Text>
      </View>
      <Text style={styles.coachOffMeta}>
        {t.count} session{t.count === 1 ? "" : "s"} you cancelled.
        {t.catchUp ? ` You keep ${t.catchUp === t.total ? "it" : `${sessionMoney(t.catchUp, currency)} of it`} if you do the catch-up${t.count === 1 ? "" : "s"}.` : ""}
      </Text>
    </View>
  );
}

// A slot whose people are away (GRIZZ, 2026-11-02): "the name stays there,
// but the colour will switch to green, meaning it's available to book".
function AwayLine({
  l,
  name,
  nameOf,
  onBook,
}: {
  l: { s: LiveSession; with: LiveSession[] };
  name: string;
  nameOf?: (s: LiveSession) => string;
  /** Opens the slot's choices: book, put a catch-up here, or see their session (GRIZZ 2026-11-16). */
  onBook: (time: string) => void;
}) {
  const time = clockLabel(l.s.starts_at);
  return (
    <Pressable style={[styles.row, styles.openRow]} onPress={() => onBook(time)}>
      <Text style={styles.openText}>
        {time} · {name}
        {l.s.repeat_id ? " 🔁" : ""}
      </Text>
      {/* Each person and why they're out (away, cancelled, no-show), then free to book. */}
      {[l.s, ...l.with].map((x, i, all) => (
        <Text key={x.id} style={styles.awayText}>
          {all.length > 1 && nameOf ? `${nameOf(x).split(" ")[0]}: ` : ""}
          {isAway(x) ? awayTag(x) : outLabel(x)}
          {i === all.length - 1 ? " · free to book" : ""}
        </Text>
      ))}
    </Pressable>
  );
}

function ToDo({
  todo,
  day,
  onBookAt,
  catchUps,
  onCatchUp,
  planOf,
  currency,
  drafts,
  name: who,
  onOpen,
  onGo,
  onChanged,
  onCatchUpsY,
}: {
  todo: LiveSession[];
  /** Today's list (shared with the home-screen widget, dayRows). */
  day: ReturnType<typeof dayRows<LiveSession>>;
  onBookAt: (time: string) => void;
  catchUps: LiveSession[];
  onCatchUp: (s: LiveSession) => void;
  planOf: Record<string, SessionPlan>;
  currency: BillingCurrency;
  drafts: number;
  name: (s: Pick<LiveSession, "client_id" | "guest_name">) => string;
  onOpen: (s: LiveSession) => void;
  onGo: (t: Tab) => void;
  onChanged: () => void;
  /** Where the catch-ups start on the page, for a notification to scroll to. */
  onCatchUpsY?: (y: number) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const done = async (s: LiveSession) => {
    setBusy(s.id);
    const { error } = await supabase.rpc("set_session_outcome", { p_id: s.id, p_outcome: "done" });
    setBusy(null);
    if (error) Alert.alert("Couldn't save", error.message);
    onChanged();
  };
  // Unmarked sessions at the same time are a group: tick who came (GRIZZ, 2026-10-31).
  const unmarked = todo.filter((s) => sessionKind(s) === "unconfirmed" && !s.client_disputed_at);
  const byTime = new Map<string, LiveSession[]>();
  for (const s of unmarked) byTime.set(s.starts_at, [...(byTime.get(s.starts_at) ?? []), s]);
  const groups = [...byTime.values()].filter((g) => g.length > 1);
  const inGroup = new Set(groups.flat().map((s) => s.id));
  const singles = todo.filter((s) => !inGroup.has(s.id));
  const clear = !todo.length && !drafts && !catchUps.length;
  return (
    <>
      {/* Today's sessions first: the 1 on 1 side is about the day (GRIZZ, 2026-11-01). */}
      <Text style={styles.sectionTitle}>Today · {dayLabel(new Date().toISOString())}</Text>
      {day.rows
        .map(({ time, line: l }) =>
          l && allOut(l) ? (
            <AwayLine key={l.s.id} l={l} name={jointName(l, who)} nameOf={who} onBook={onBookAt} />
          ) : l ? (
            <SessionLine key={l.s.id} s={l.s} name={jointName(l, who)} others={l.with} nameOf={who} onOpen={onOpen} />
          ) : (
            <Pressable key={`open-${time}`} style={[styles.row, styles.openRow]} onPress={() => onBookAt(time)}>
              <Text style={styles.openText}>{time} · Available</Text>
            </Pressable>
          )
        )}
      {!day.booked.length ? (
        <Text style={styles.helper}>{day.open.length ? `No sessions booked today. Open from ${day.open[0]}.` : "No sessions booked today."}</Text>
      ) : null}

      {clear ? <Text style={styles.helper}>All clear 👍 Every past session is marked and every invoice is sent.</Text> : null}

      {drafts ? (
        <Pressable style={styles.notice} onPress={() => onGo("invoices")}>
          <Text style={styles.noticeText}>
            {drafts} invoice{drafts === 1 ? " is" : "s are"} ready to check and send. Tap to see.
          </Text>
        </Pressable>
      ) : null}

      {todo.length ? <Text style={styles.sectionTitle}>Did these happen?</Text> : null}
      {groups.map((g) => (
        <GroupCheck key={g[0].starts_at} sessions={g} name={who} planOf={planOf} currency={currency} onChanged={onChanged} />
      ))}
      {singles.map((s) => {
        const kind = sessionKind(s);
        return (
          <View key={s.id} style={[styles.row, { borderLeftColor: themeBg(KIND_STYLE[kind].colour) }]}>
            <Text style={styles.rowTitle}>
              {who(s)} · {dayLabel(s.starts_at)}, {clockLabel(s.starts_at)}
              {s.makeup_for ? "  " : ""}
              <CatchUpTag show={s.makeup_for} />
            </Text>
            <Text style={[styles.rowKind, { color: themeText(KIND_STYLE[kind].colour) }]}>
              {s.client_disputed_at ? "They say it didn't happen. Check and fix it." : kind === "decide" ? "Cancelled: charge or credit?" : "Not marked yet"}
            </Text>
            <View style={styles.actions}>
              {kind === "unconfirmed" ? (
                <Pressable style={styles.smallButton} onPress={() =>
                    // Asks first: a mistaken tap marked a cancelled session done (GRIZZ 2026-11-02).
                    Alert.alert(`Did ${who(s).split(" ")[0]} train?`, `${dayLabel(s.starts_at)} at ${clockLabel(s.starts_at)}.`, [
                      { text: "No", style: "cancel" },
                      { text: "Yes, they came", onPress: () => done(s) },
                    ])
                  } disabled={busy === s.id}>
                  {busy === s.id ? <ActivityIndicator color={themeText("#0F172A")} /> : <Text style={styles.smallButtonText}>✓ Came</Text>}
                </Pressable>
              ) : null}
              <Pressable style={styles.outline} onPress={() => onOpen(s)}>
                <Text style={styles.outlineText}>{kind === "unconfirmed" ? "Cancelled / No-show" : "Open"}</Text>
              </Pressable>
            </View>
          </View>
        );
      })}

      {/* Book by the end of the month, or credit / move to next month before invoicing (GRIZZ, 2026-11-02). */}
      <View onLayout={(e) => onCatchUpsY?.(e.nativeEvent.layout.y)}>
        <CatchUpRows catchUps={catchUps} name={who} onCatchUp={onCatchUp} onChanged={onChanged} />
      </View>

    </>
  );
}

// Clients who haven't signed the agreement for their current terms. Send
// pushes them a reminder to sign under Menu › My sessions; Clear takes them
// off the list until their terms change (0191, GRIZZ 2026-11-04).
function NotSigned({
  unsigned,
  name: who,
  onChanged,
}: {
  unsigned: SessionPlan[];
  name: (s: Pick<LiveSession, "client_id" | "guest_name">) => string;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  if (!unsigned.length) return null;
  const send = async (p: SessionPlan) => {
    const first = who({ client_id: p.client_id }).split(" ")[0];
    setBusy(p.client_id);
    const { error } = await supabase.rpc("send_session_agreement", { p_client: p.client_id });
    setBusy(null);
    if (error) return Alert.alert("Couldn't send", error.message);
    toast("Sent ✅", `${first} got a notification to sign the agreement under Menu › My sessions.`);
    onChanged();
  };
  const clear = (p: SessionPlan) => {
    const first = who({ client_id: p.client_id }).split(" ")[0];
    Alert.alert(`Clear ${first}?`, `${first} comes off this list and doesn't need to sign. If you change their fee, rule or times, they come back.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Clear",
        onPress: async () => {
          setBusy(p.client_id);
          const { error } = await supabase.rpc("clear_session_agreement", { p_client: p.client_id, p_clear: true });
          setBusy(null);
          if (error) return Alert.alert("Couldn't clear", error.message);
          onChanged();
        },
      },
    ]);
  };
  return (
    <View style={{ marginTop: 24 }}>
      <Text style={styles.sectionTitle}>Not signed yet</Text>
      <Text style={styles.meta}>The session agreement for their current terms.</Text>
      {unsigned.map((p) => (
        <View key={p.client_id} style={[styles.row, styles.signRow]}>
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle} numberOfLines={1}>
              {who({ client_id: p.client_id }).trim()}
            </Text>
            {p.agreement_sent_at ? (
              <Text style={styles.meta}>
                Sent {new Date(p.agreement_sent_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
              </Text>
            ) : null}
          </View>
          {busy === p.client_id ? (
            <ActivityIndicator color={themeText(BRAND_GOLD)} />
          ) : (
            <>
              <Pressable style={styles.signButton} onPress={() => send(p)} accessibilityLabel="Send the agreement">
                <Text style={styles.smallButtonText}>{p.agreement_sent_at ? "Resend" : "Send"}</Text>
              </Pressable>
              <Pressable style={styles.signClear} onPress={() => clear(p)} accessibilityLabel="Clear, no signature needed">
                <Text style={styles.outlineText}>Clear</Text>
              </Pressable>
            </>
          )}
        </View>
      ))}
    </View>
  );
}

// A group session: tick who came. The rest are forfeited (charged) or
// credited, the trainer's choice (GRIZZ, 2026-10-31).
function GroupCheck({
  sessions,
  name: who,
  planOf,
  currency,
  onChanged,
}: {
  sessions: LiveSession[];
  name: (s: Pick<LiveSession, "client_id" | "guest_name">) => string;
  planOf: Record<string, SessionPlan>;
  currency: BillingCurrency;
  onChanged: () => void;
}) {
  const [came, setCame] = useState<Set<string>>(new Set(sessions.map((s) => s.id)));
  const [missed, setMissed] = useState<"charge" | "credit">("charge");
  const [saving, setSaving] = useState(false);
  const absent = sessions.filter((s) => !came.has(s.id));
  // The alone price: one person training alone pays it and whoever missed
  // pays the balance. The invoice works it out by itself (0222), so nothing
  // is saved here; this just shows the trainer what will happen.
  const fees = groupFees(
    sessions.map((s) => ({
      id: s.id,
      came: came.has(s.id),
      fee: Number(planOf[s.client_id ?? ""]?.fee ?? s.fee),
      soloFee: planOf[s.client_id ?? ""]?.solo_fee != null ? Number(planOf[s.client_id ?? ""].solo_fee) : null,
    }))
  );
  const special = sessions.find((s) => came.has(s.id) && fees[s.id] !== Number(planOf[s.client_id ?? ""]?.fee ?? s.fee));
  const save = async () => {
    setSaving(true);
    let failed = 0;
    for (const s of sessions) {
      if (came.has(s.id)) {
        const { error } = await supabase.rpc("set_session_outcome", { p_id: s.id, p_outcome: "done" });
        if (error) failed++;
      } else {
        const { error } = await supabase.rpc("set_session_outcome", { p_id: s.id, p_outcome: "no_show" });
        if (error) failed++;
        // In the app or not, the same rules (GRIZZ, 2026-11-18).
        else if (missed === "credit") {
          const r = await supabase.rpc("set_session_charge", { p_id: s.id, p_charge: "credit" });
          if (r.error) failed++;
        }
      }
    }
    setSaving(false);
    if (failed) Alert.alert("Some didn't save", "Pull down to refresh and try again.");
    onChanged();
  };
  return (
    <View style={[styles.row, { borderLeftColor: themeBg(KIND_STYLE.unconfirmed.colour) }]}>
      <Text style={styles.rowTitle}>
        Group · {dayLabel(sessions[0].starts_at)}, {clockLabel(sessions[0].starts_at)}
      </Text>
      <Text style={styles.rowBody}>Tick who came:</Text>
      {sessions.map((s) => {
        const on = came.has(s.id);
        return (
          <Pressable
            key={s.id}
            style={styles.tickRow}
            onPress={() => {
              const next = new Set(came);
              if (on) next.delete(s.id);
              else next.add(s.id);
              setCame(next);
            }}
          >
            <View style={[styles.tick, on && styles.tickOn]}>{on ? <Text style={styles.tickMark}>✓</Text> : null}</View>
            <Text style={styles.tickText}>{who(s)}</Text>
          </Pressable>
        );
      })}
      {absent.length ? (
        <>
          <Text style={styles.rowBody}>{absent.length === 1 ? "The one who didn't come:" : "The ones who didn't come:"}</Text>
          <View style={styles.chips}>
            <Pressable style={[styles.chip, missed === "charge" && styles.chipOn]} onPress={() => setMissed("charge")}>
              <Text style={[styles.chipText, missed === "charge" && styles.chipTextOn]}>🔴 Forfeit (charged)</Text>
            </Pressable>
            <Pressable style={[styles.chip, missed === "credit" && styles.chipOn]} onPress={() => setMissed("credit")}>
              <Text style={[styles.chipText, missed === "credit" && styles.chipTextOn]}>🟢 Credit</Text>
            </Pressable>
          </View>
        </>
      ) : null}
      {special ? (
        <Text style={styles.rowBody}>
          {who(special)} trained alone, so pays {money(fees[special.id], currency)}.
          {absent.map((a) => ` ${who(a)} pays the ${money(fees[a.id], currency)} balance.`).join("")}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <Pressable style={styles.smallButton} onPress={save} disabled={saving}>
          {saving ? <ActivityIndicator color={themeText("#0F172A")} /> : <Text style={styles.smallButtonText}>Save</Text>}
        </Pressable>
      </View>
    </View>
  );
}

function CalendarTab({
  month,
  onMonth,
  sessions,
  clients,
  plans,
  settings,
  name: who,
  makeup,
  onMakeupDone,
  onMakeup,
  catchUps = [],
  bookAt,
  onBookAtDone,
  onOpen,
  onChanged,
}: {
  /** Put a catch-up client in a free slot (GRIZZ 2026-11-16). */
  onMakeup?: (s: LiveSession) => void;
  /** Catch-ups owed, to pick from when a green slot is tapped. */
  catchUps?: LiveSession[];
  month: string;
  onMonth: (m: string) => void;
  sessions: LiveSession[];
  clients: ClientInfo[];
  plans: SessionPlan[];
  settings: SessionSettings | null;
  makeup: LiveSession | null;
  onMakeupDone: () => void;
  bookAt?: string | null;
  onBookAtDone?: () => void;
  name: (s: Pick<LiveSession, "client_id" | "guest_name">) => string;
  onOpen: (s: LiveSession) => void;
  onChanged: () => void;
}) {
  const [day, setDay] = useState<string>(dayKey(new Date()));
  // The coach's own holidays show on their month calendar too (GRIZZ 2026-12-02:
  // "I don't see it on the calendar"): blue days with a 🌴, like the clients see.
  const { trainer: me } = useAuth();
  const { timeOff, reload: reloadTimeOff } = useTimeOff(me?.id);
  const holidays = useMemo(() => asHolidays(timeOff), [timeOff]);
  const offDays = useMemo(() => daysCancelled(sessions), [sessions]);
  const currency = settings?.currency ?? "ZAR";
  const [adding, setAdding] = useState(false);
  const [addAt, setAddAt] = useState<string | null>(null);
  // A green slot tapped: book a session or put a catch-up client there (GRIZZ 2026-11-16).
  const [slot, setSlot] = useState<{ day: string; time: string } | null>(null);
  const fromSlot = useRef(false);
  useEffect(() => {
    if (!bookAt) return;
    const today = dayKey(new Date());
    setDay(today);
    // A green slot tapped on Today: the same choices as on the calendar.
    if (makeup) {
      setAddAt(bookAt);
      setAdding(true);
    } else setSlot({ day: today, time: bookAt });
    onBookAtDone?.();
  }, [bookAt]);
  const [importing, setImporting] = useState(false);
  // The setup guide's "Show me" opens Bring in sessions (GRIZZ, 2026-11-10).
  useEffect(() => {
    if (makeup) return;
    const take = () => takeGuideOpen("import") && setImporting(true);
    take();
    return onGuideOpen(take);
  }, [makeup]);
  const list = sessions.filter((s) => s.status !== "removed" && dayKey(s.starts_at) === day);
  // Away sessions keep their slot: shown green with the name, free to book (0184).
  const taken = list.filter((s) => s.status === "booked" || s.status === "done" || freedSlot(s, new Date())).map((s) => ({ time: clockLabel(s.starts_at), minutes: s.minutes }));
  // Open slots show as "???" between bookings (GRIZZ 2026-11-01), today and later only.
  const today = dayKey(new Date());
  const nowClock = clockLabel(new Date().toISOString());
  const open =
    day < today ? [] : openSlots(settings?.day_start ?? "05:00", settings?.day_end ?? "20:00", settings?.minutes ?? 60, taken).filter((t) => (day > today || t > nowClock) && !isTimeOff(timeOff, atTime(day, t)));
  const shown = jointLines(list).map((l) => ({ ...l, time: clockLabel(l.s.starts_at) }));
  const lines = [
    ...shown,
    // A day freed by a client who stopped training (0207) shows its gaps green even when it's empty now.
    ...(list.length || sessions.some((s) => s.status === "removed" && !!s.stop_id && dayKey(s.starts_at) === day)
      ? open.map((t) => ({ time: t, s: null, with: [] as LiveSession[] }))
      : []),
  ].sort((a, b) => a.time.localeCompare(b.time));
  const book = (t: string | null) => {
    setAddAt(t);
    setAdding(true);
  };
  // Already booking a catch-up: straight to it. Otherwise ask what goes in the slot.
  const choose = (t: string) => (makeup || !onMakeup ? book(t) : setSlot({ day, time: t }));
  // Next or previous day by swiping or the ‹ › arrows (GRIZZ, 2026-11-01:
  // "swipe left to get to the next day"); the month follows.
  const goDay = (by: number) => {
    const [y, m, d] = day.split("-").map(Number);
    const next = dayKey(new Date(y, m - 1, d + by));
    setDay(next);
    if (next.slice(0, 7) !== month.slice(0, 7)) onMonth(`${next.slice(0, 7)}-01`);
  };
  const goDayRef = useRef(goDay);
  goDayRef.current = goDay;
  const swipe = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 24 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
        onPanResponderRelease: (_e, g) => {
          if (g.dx <= -50) goDayRef.current(1);
          else if (g.dx >= 50) goDayRef.current(-1);
        },
      }),
    []
  );
  return (
    <>
      {makeup ? (
        <View style={styles.notice}>
          <Text style={styles.noticeText}>
            Booking a catch-up for {who(makeup)} (for {dayLabel(makeup.starts_at)}). Tap a day, then ＋ Book. You set its price when you book it.
          </Text>
          <Pressable onPress={onMakeupDone}>
            <Text style={styles.link}>Stop</Text>
          </Pressable>
        </View>
      ) : null}
      <SessionMonthCalendar month={month} onMonth={onMonth} sessions={sessions} selected={day} onSelect={setDay} holidays={holidays} offDays={offDays} />
      <View {...swipe.panHandlers}>
      <View style={styles.dayNav}>
        <Pressable onPress={() => goDay(-1)} hitSlop={12} accessibilityLabel="Day before">
          <Text style={styles.arrow}>‹</Text>
        </Pressable>
        <Text style={[styles.sectionTitle, { marginTop: 0, marginBottom: 0 }]}>{dayLabel(day)}</Text>
        <Pressable onPress={() => goDay(1)} hitSlop={12} accessibilityLabel="Next day">
          <Text style={styles.arrow}>›</Text>
        </Pressable>
      </View>
      <DayLostCard sessions={list} currency={currency} />
      {lines.map((l) =>
        l.s && [l.s, ...l.with].every(coachCancelled) ? (
          <CoachOffLine
            key={l.s.id}
            l={{ s: l.s, with: l.with }}
            name={jointName({ s: l.s, with: l.with }, who)}
            currency={currency}
            free={freedSlot(l.s) && !isTimeOff(timeOff, l.s.starts_at)}
            onPress={() => (freedSlot(l.s!) ? choose(l.time) : onOpen(l.s!))}
          />
        ) : l.s && allOut({ s: l.s, with: l.with }) ? (
          <AwayLine key={l.s.id} l={{ s: l.s, with: l.with }} name={jointName({ s: l.s, with: l.with }, who)} nameOf={who} onBook={choose} />
        ) : l.s ? (
          <SessionLine key={l.s.id} s={l.s} name={jointName({ s: l.s, with: l.with }, who)} others={l.with} nameOf={who} onOpen={onOpen} />
        ) : (
          <Pressable key={`open-${l.time}`} style={[styles.row, styles.openRow]} onPress={() => choose(l.time)}>
            <Text style={styles.openText}>{l.time} · Available</Text>
          </Pressable>
        ),
      )}
      {list.length === 0 ? (
        <Text style={styles.helper}>{open.length ? `Nothing booked. Open from ${open[0]} to ${settings?.day_end?.slice(0, 5) ?? "20:00"}.` : "Nothing booked."}</Text>
      ) : null}
      {list.length && open.length ? <Text style={styles.meta}>Tap an available slot to book it.</Text> : null}
      </View>
      <Pressable style={styles.button} onPress={() => book(null)}>
        <Text style={styles.buttonText}>
          ＋ Book {makeup ? "the catch-up" : "a session"} on {dayLabel(day)}
        </Text>
      </Pressable>
      {/* Away or can't train: block it out, clients are told and not charged (GRIZZ, 2026-11-01). */}
      {makeup ? null : (
        <TimeOffSection
          day={day}
          blocks={timeOff}
          sessions={sessions}
          currency={currency}
          name={who}
          onChanged={() => {
            reloadTimeOff();
            onChanged();
          }}
          leading={
            <Pressable style={styles.smallOutline} onPress={() => setImporting(true)} accessibilityLabel="Bring in sessions from your calendar">
              <Text style={styles.smallOutlineText}>Bring in</Text>
            </Pressable>
          }
        />
      )}
      <CalendarImportModal
        visible={importing}
        clients={clients}
        sessions={sessions}
        hasFee={settings?.fee != null}
        onClose={() => setImporting(false)}
        onBooked={() => {
          setImporting(false);
          onChanged();
        }}
      />
      <Text style={styles.meta}>
        🟡 trained · 🔴 late cancellation or no-show · 🟢 cancelled in time · ✈️ away (green box: free to book) · 🔁 catch-up owed · 🔵 you cancelled · 🟠 needs you · ⚪ booked. A 🔁 after a name means every week, 👥 a joint session.
      </Text>
      <SlotChoiceModal
        slot={slot ? { ...slot, away: sessions.filter((s) => freedSlot(s, new Date()) && dayKey(s.starts_at) === slot.day && clockLabel(s.starts_at) === slot.time) } : null}
        catchUps={catchUps}
        name={who}
        onBook={() => {
          const t = slot?.time ?? null;
          setSlot(null);
          book(t);
        }}
        onCatchUp={(s) => {
          const t = slot?.time ?? null;
          setSlot(null);
          fromSlot.current = true;
          onMakeup?.(s);
          book(t);
        }}
        onOpen={(s) => {
          setSlot(null);
          onOpen(s);
        }}
        onClose={() => setSlot(null)}
      />
      <AddSessionModal
        visible={adding}
        day={day}
        initialTime={addAt}
        clients={makeup ? clients.filter((c) => c.id === makeup.client_id) : clients.filter((c) => plans.some((p) => p.client_id === c.id && p.active))}
        makeupFor={makeup?.id ?? null}
        makeupCharge={makeup ? catchUpPrice(makeup) : null}
        // A catch-up for someone not in the app is booked by their calendar name (GRIZZ, 2026-11-03).
        guests={makeup ? (makeup.client_id || !makeup.guest_name ? [] : [makeup.guest_name]) : diaryNames(sessions)}
        groups={makeup ? [] : usualGroups(sessions)}
        plans={plans}
        settings={settings}
        booked={list
          .filter((s) => s.status === "booked" || s.status === "done")
          .map((s) => ({ time: clockLabel(s.starts_at), minutes: s.minutes, names: s.status === "booked" ? [who(s).split(" ")[0]] : [] }))}
        owed={makeup ? [] : catchUps}
        priceFor={(m) => catchUpPrice(m)}
        onClose={() => {
          setAdding(false);
          // Picked from a green slot and closed without booking: back to normal.
          if (fromSlot.current && makeup) onMakeupDone();
          fromSlot.current = false;
        }}
        onSaved={() => {
          setAdding(false);
          fromSlot.current = false;
          if (makeup) onMakeupDone();
          onChanged();
        }}
      />
    </>
  );
}

/** A catch-up is always free, and why in plain words (src/lib/catchUpPrice.ts). */
export function catchUpPrice(missed: LiveSession): CatchUpCharge {
  return catchUpCharge(missed, { day: (iso) => dayLabel(iso) });
}

function AddSessionModal({
  visible,
  day,
  clients,
  plans,
  settings,
  booked,
  makeupFor,
  makeupCharge = null,
  initialTime,
  guests = [],
  groups = [],
  owed = [],
  priceFor,
  onClose,
  onSaved,
}: {
  /** Catch-ups owed: booking one of these people asks if it's their catch-up (GRIZZ 2026-11-16). */
  owed?: LiveSession[];
  priceFor?: (missed: LiveSession) => CatchUpCharge;
  /** People not in the app who train together, e.g. ["Camilla", "Jade"]. */
  groups?: string[][];
  visible: boolean;
  day: string;
  initialTime?: string | null;
  clients: ClientInfo[];
  /** People on the calendar who aren't in the app (names). */
  guests?: string[];
  makeupFor: string | null;
  /** What the catch-up costs and why, filled in for the coach to check (GRIZZ, 2026-11-03). */
  makeupCharge?: CatchUpCharge | null;
  plans: SessionPlan[];
  settings: SessionSettings | null;
  /** Sessions already that day, with who's in them (to add someone to one). */
  booked: { time: string; minutes: number; names?: string[] }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  // Who: one or more people, booked together as one joint session (GRIZZ,
  // 2026-11-01: "Jade & Camilla always train together"). App clients by id,
  // people not in the app by name.
  const [picked, setPicked] = useState<string[]>([]);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState("");
  const [time, setTime] = useState<string | null>(null);
  const [weekly, setWeekly] = useState(false);
  const [saving, setSaving] = useState(false);
  const [price, setPrice] = useState("");
  // A normal booking for someone owed a catch-up, switched to be that catch-up.
  const [asCatchUp, setAsCatchUp] = useState<LiveSession | null>(null);
  useEffect(() => {
    if (visible) {
      setAsCatchUp(null);
      setPrice(makeupCharge ? String(makeupCharge.price) : "");
      setPicked(
        clients.length === 1 && !guests.length ? [`c:${clients[0].id}`] : makeupFor && !clients.length && guests.length === 1 ? [`g:${guests[0]}`] : []
      );
      setTyping(false);
      setTyped("");
      setTime(initialTime ?? null);
      setWeekly(false);
    }
  }, [visible]);
  const toggle = (key: string) => {
    // A catch-up is for one person.
    if (makeupFor) return setPicked([key]);
    setPicked((p) => (p.includes(key) ? p.filter((k) => k !== key) : [...p, key]));
  };
  // Typed the way it's written in the calendar, "Jade & Camilla" is two people
  // (GRIZZ, 2026-11-01); a part that's an app client's name books that client.
  const typedParts = typing ? splitNames(typed.slice(0, 120), guests).map((n) => n.slice(0, 60)) : [];
  const clientFor = (n: string) => {
    const k = diaryKey(n);
    return clients.find((c) => diaryKey(c.name) === k) ?? clients.find((c) => diaryKey(c.name.split(" ")[0]) === k && clients.filter((x) => diaryKey(x.name.split(" ")[0]) === k).length === 1);
  };
  const appIds = [...new Set([...picked.filter((k) => k.startsWith("c:")).map((k) => k.slice(2)), ...typedParts.map((n) => clientFor(n)?.id).filter((x): x is string => !!x)])];
  const names = [...new Set([...picked.filter((k) => k.startsWith("g:")).map((k) => k.slice(2)), ...typedParts.filter((n) => !clientFor(n))])];
  const count = appIds.length + names.length;
  const firstClient = appIds[0] ?? null;
  // One person picked who's owed a catch-up: ask if this is it, so it's never
  // booked as a normal session by mistake (GRIZZ 2026-11-16, Daniel).
  const theirOwed =
    makeupFor || count !== 1
      ? []
      : owed
          .filter((o) => (firstClient ? o.client_id === firstClient : !o.client_id && diaryKey(o.guest_name) === diaryKey(names[0])))
          .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  useEffect(() => {
    if (asCatchUp && !theirOwed.some((o) => o.id === asCatchUp.id)) setAsCatchUp(null);
  }, [theirOwed.map((o) => o.id).join(",")]);
  const catchUpFor = makeupFor ?? asCatchUp?.id ?? null;
  const pickCatchUp = (o: LiveSession | null) => {
    setAsCatchUp(o);
    setPrice(o ? String(priceFor ? priceFor(o).price : 0) : "");
    if (o) setWeekly(false);
  };
  const save = async () => {
    if (!count || !time) return;
    const fee = Number(price.replace(",", ".").replace(/[^\d.]/g, ""));
    if (catchUpFor && (!price.trim() || !Number.isFinite(fee) || fee < 0)) return Alert.alert("Type a price", "What this catch-up costs, e.g. 350, or 0 if it's free.");
    setSaving(true);
    // The price the coach typed goes on the catch-up session itself (GRIZZ, 2026-11-03).
    const setPriceOn = async (id: string | undefined, now: number | undefined) => {
      if (!catchUpFor || !id || Number(now) === fee) return;
      const r = await supabase.rpc("set_session_fee", { p_id: id, p_fee: fee });
      if (r.error) failed.push(`Price: ${r.error.message}`);
    };
    const at = atTime(day, time);
    const failed: string[] = [];
    let weeklyFailed = false;
    for (const id of appIds) {
      const { data, error } = await supabase.rpc("add_live_session", { p_client: id, p_starts_at: at, p_makeup_for: catchUpFor });
      if (error) {
        failed.push(`${clients.find((c) => c.id === id)?.name ?? "Client"}: ${error.message}`);
        continue;
      }
      await setPriceOn(data?.id, data?.fee);
      // "Every week" (GRIZZ 2026-11-01): the same slot repeats from this day on.
      if (weekly && !catchUpFor && data?.id) {
        const r = await supabase.rpc("repeat_live_session", { p_id: data.id });
        if (r.error) weeklyFailed = true;
      }
    }
    if (names.length && catchUpFor) {
      // A catch-up for someone not in the app: linked to the session they missed (0187).
      const { data, error } = await supabase.rpc("add_diary_catch_up", {
        p_makeup_for: catchUpFor,
        p_starts_at: at,
        p_minutes: settings?.minutes ?? 60,
      });
      if (error) failed.push(`${names[0]}: ${error.message}`);
      else await setPriceOn(data?.id, data?.fee);
    } else if (names.length) {
      // Not in the app: on the calendar by name, at their own price if they have one.
      const { error } = await supabase.rpc("import_live_sessions", {
        p_rows: names.map((name) => ({ client_id: null, name, starts_at: at, minutes: settings?.minutes ?? 60, repeat: weekly })),
      });
      if (error) failed.push(`${names.join(" & ")}: ${error.message}`);
      else {
        const { data: fees } = await supabase.from("diary_name_fees").select("name_key, fee").in("name_key", names.map(diaryKey));
        for (const name of names) {
          const f = (fees ?? []).find((x) => x.name_key === diaryKey(name));
          if (f) await supabase.rpc("set_diary_fee", { p_name: name, p_fee: Number(f.fee) });
        }
      }
    }
    setSaving(false);
    if (failed.length) Alert.alert("Couldn't book everyone", failed.join("\n"));
    else if (weeklyFailed) toast("Booked for this day only", "Couldn't make it weekly for everyone. Tap the session › 🔁 Repeat every week.");
    onSaved();
  };
  const chip = (key: string, label: string) => {
    const on = picked.includes(key);
    return (
      <Pressable key={key} style={[styles.chip, on && styles.chipOn]} onPress={() => toggle(key)}>
        <Text style={[styles.chipText, on && styles.chipTextOn]}>
          {on && !makeupFor ? "✓ " : ""}
          {label}
        </Text>
      </Pressable>
    );
  };
  // Sessions already booked that day: tap one to add people to it (a joint session).
  const joinable = [...new Set(booked.filter((b) => b.names?.length).map((b) => b.time))].map((t) => ({
    time: t,
    names: booked.filter((b) => b.time === t).flatMap((b) => b.names ?? []),
  }));
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardSafe>
        <View style={styles.backdrop}>
          <ScrollView style={styles.sheet} contentContainerStyle={{ paddingBottom: 28 }} keyboardShouldPersistTaps="handled">
            <Text style={styles.sectionTitle}>
            {makeupFor ? "Book the catch-up" : "Book a session"} · {dayLabel(day)}
          </Text>
          {clients.length === 0 && !guests.length && makeupFor ? (
            <Text style={styles.helper}>Set up a client's sessions on the Clients tab first (their fee and cancellation rule).</Text>
          ) : (
            <>
              <Text style={styles.label}>Who?</Text>
              {makeupFor ? null : <Text style={styles.meta}>Tap two or more people to book them together as one joint session 👥.</Text>}
              <View style={[styles.chips, { marginTop: 6 }]}>
                {/* People who usually train together: one tap books them all. */}
                {makeupFor
                  ? null
                  : groups.map((g) => {
                      const keys = g.map((n) => `g:${n}`);
                      const on = keys.every((k) => picked.includes(k));
                      return (
                        <Pressable
                          key={keys.join("|")}
                          style={[styles.chip, on && styles.chipOn]}
                          onPress={() => setPicked((p) => (on ? p.filter((k) => !keys.includes(k)) : [...new Set([...p, ...keys])]))}
                        >
                          <Text style={[styles.chipText, on && styles.chipTextOn]}>{g.join(" & ")}</Text>
                        </Pressable>
                      );
                    })}
                {clients.map((c) => chip(`c:${c.id}`, c.name))}
                {guests.map((g) => chip(`g:${g}`, g))}
                {makeupFor ? null : (
                  <Pressable style={[styles.chip, typing && styles.chipOn]} onPress={() => setTyping(!typing)}>
                    <Text style={[styles.chipText, typing && styles.chipTextOn]}>＋ Someone not in the app</Text>
                  </Pressable>
                )}
              </View>
              {typing ? (
                <TextInput style={styles.nameInput} value={typed} onChangeText={setTyped} placeholder="As in your calendar, e.g. Jade & Camilla" placeholderTextColor="#64748B" maxLength={120} autoFocus />
              ) : null}
              {count > 1 ? <Text style={[styles.meta, { color: themeText(BRAND_GOLD) }]}>One joint session: {[...appIds.map((id) => clients.find((c) => c.id === id)?.name.split(" ")[0] ?? ""), ...names].join(" & ")}</Text> : null}
              <Text style={styles.label}>What time?</Text>
              <SessionTimeChips
                dayStart={settings?.day_start ?? "05:00"}
                dayEnd={settings?.day_end ?? "20:00"}
                minutes={plans.find((p) => p.client_id === firstClient)?.minutes ?? settings?.minutes ?? 60}
                booked={booked}
                selected={time ? [time] : []}
                onPick={setTime}
              />
              {joinable.length && !makeupFor ? (
                <>
                  <Text style={styles.meta}>Or add them to a session already booked:</Text>
                  <View style={[styles.chips, { marginTop: 6 }]}>
                    {joinable.map((j) => {
                      const on = time === j.time;
                      return (
                        <Pressable key={j.time} style={[styles.chip, on && styles.chipOn]} onPress={() => setTime(j.time)}>
                          <Text style={[styles.chipText, on && styles.chipTextOn]}>
                            {j.time} with {j.names.join(" & ")}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </>
              ) : null}
              {theirOwed.length ? (
                <>
                  <Text style={styles.label}>Is this a catch-up?</Text>
                  <Text style={styles.meta}>
                    {(names[0] ?? clients.find((c) => c.id === firstClient)?.name ?? "They").split(" ")[0]} {theirOwed.length === 1 ? "is owed a catch-up" : `is owed ${theirOwed.length} catch-ups`}.
                  </Text>
                  <View style={[styles.chips, { marginTop: 6 }]}>
                    <Pressable style={[styles.chip, !asCatchUp && styles.chipOn]} onPress={() => pickCatchUp(null)}>
                      <Text style={[styles.chipText, !asCatchUp && styles.chipTextOn]}>Normal session</Text>
                    </Pressable>
                    <Pressable style={[styles.chip, !!asCatchUp && styles.chipOn]} onPress={() => pickCatchUp(theirOwed[0])}>
                      <Text style={[styles.chipText, !!asCatchUp && styles.chipTextOn]}>🔁 Catch-up for {dayLabel(theirOwed[0].starts_at)}</Text>
                    </Pressable>
                  </View>
                </>
              ) : null}
              {catchUpFor ? (
                <>
                  {/* One rule, no price to type (GRIZZ 2026-11-22: "Least confusion comes from standard systems"). */}
                  <Text style={styles.label}>Price: free</Text>
                  <Text style={styles.meta}>
                    {(makeupFor ? makeupCharge?.why : asCatchUp && priceFor ? priceFor(asCatchUp).why : null) ?? "Catch-ups are free: the session they missed stays on their invoice."}
                  </Text>
                </>
              ) : (
                <>
                  <Text style={styles.label}>How often?</Text>
                  <View style={styles.chips}>
                    <Pressable style={[styles.chip, !weekly && styles.chipOn]} onPress={() => setWeekly(false)}>
                      <Text style={[styles.chipText, !weekly && styles.chipTextOn]}>Just this day</Text>
                    </Pressable>
                    <Pressable style={[styles.chip, weekly && styles.chipOn]} onPress={() => setWeekly(true)}>
                      <Text style={[styles.chipText, weekly && styles.chipTextOn]}>Every week from then</Text>
                    </Pressable>
                  </View>
                </>
              )}
              <Pressable style={[styles.button, !(count && time) && { opacity: 0.5 }]} onPress={save} disabled={!count || !time || saving}>
                {saving ? <ActivityIndicator color={themeText("#0F172A")} /> : <Text style={styles.buttonText}>{count > 1 ? `Book them together (${count})` : "Book it"}</Text>}
              </Pressable>
            </>
          )}
          <Pressable style={styles.closeRow} onPress={onClose}>
            <Text style={styles.closeText}>Close</Text>
          </Pressable>
            <SafeBottom />
          </ScrollView>
        </View>
      </KeyboardSafe>
    </Modal>
  );
}

function ClientsTab({
  clients,
  planOf,
  signed,
  settings,
  onChanged,
  oneOnOne,
  onOpenPage,
  sessions,
  aways = [],
  onAway,
  stops = [],
  onStop,
  pairs = [],
}: {
  /** Pairs who train together (0224). */
  pairs?: SessionPair[];
  sessions: LiveSession[];
  /** Clients marked away (0184); onAway opens the Away calendar. */
  aways?: ClientAway[];
  onAway?: (who: AwayWho) => void;
  /** Clients who stopped training (0207); onStop opens the Stopped sheet. */
  stops?: ClientStop[];
  onStop?: (who: AwayWho) => void;
  clients: ClientInfo[];
  planOf: Record<string, SessionPlan>;
  signed: Record<string, SessionAgreement>;
  settings: SessionSettings | null;
  onChanged: () => void;
  // The 1 on 1 side's Clients tab: also lists 1 on 1 clients with no sessions set up yet.
  oneOnOne?: boolean;
  onOpenPage?: (clientId: string) => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [showOthers, setShowOthers] = useState(false);
  const [addingPerson, setAddingPerson] = useState(false);
  const [contractOpen, setContractOpen] = useState(false);
  // Phone Back goes from a client back to the list, one step at a time.
  useStepBack(picked !== null, () => setPicked(null));
  // Each client's contract starts closed.
  useEffect(() => setContractOpen(false), [picked]);
  useStepBack(showOthers, () => setShowOthers(false));
  const withPlan = clients.filter((c) => planOf[c.id]);
  // 1 on 1 clients, and anyone already on the calendar (an import), not set up yet.
  const onCalendar = new Set(sessions.filter((s) => s.client_id && s.status !== "removed").map((s) => s.client_id as string));
  const notSetUp = oneOnOne ? clients.filter((c) => !planOf[c.id] && (c.one_on_one || c.live_only || onCalendar.has(c.id))) : [];
  const others = clients.filter((c) => !planOf[c.id] && !notSetUp.includes(c));
  if (picked) {
    const c = clients.find((x) => x.id === picked);
    const plan = planOf[picked] ?? null;
    return (
      <>
        <Pressable onPress={() => setPicked(null)} hitSlop={10}>
          <Text style={styles.back}>‹ All clients</Text>
        </Pressable>
        <Text style={styles.sectionTitle}>{c?.name}</Text>
        {/* Going away: tap, pick the last day on a calendar (GRIZZ, 2026-11-02). */}
        {onAway ? (
          <Pressable
            style={[styles.outline, { marginBottom: 12 }, awayOf(aways, { clientId: picked, name: c?.name ?? "" }) && styles.awayButton]}
            onPress={() => onAway({ clientId: picked, name: c?.name ?? "Client" })}
          >
            <Text style={styles.outlineText}>
              {(() => {
                const a = awayOf(aways, { clientId: picked, name: c?.name ?? "" });
                return a ? `✈️ Away ${awaySpan(a)} · tap to change` : "✈️ Away: going away for a while";
              })()}
            </Text>
          </Pressable>
        ) : null}
        {/* Hasn't paid: hold their sessions until they do (GRIZZ, 2026-11-09). */}
        <HoldButton who={{ clientId: picked, name: c?.name ?? "Client" }} aways={aways} onChanged={onChanged} />
        {/* Stopped training: every upcoming session comes off, the times turn green (GRIZZ, 2026-11-10). */}
        {onStop ? (
          <Pressable style={[styles.stopButton, stopOf(stops, { clientId: picked, name: c?.name ?? "" }) && styles.stopOn]} onPress={() => onStop({ clientId: picked, name: c?.name ?? "Client" })}>
            <Text style={styles.stopText}>
              {(() => {
                const st = stopOf(stops, { clientId: picked, name: c?.name ?? "" });
                return st ? `🛑 Stopped from ${dayLabel(`${st.from_on}T12:00:00`)} · tap to undo` : "🛑 Stopped training with you";
              })()}
            </Text>
          </Pressable>
        ) : null}
        {onOpenPage ? (
          // Says what's there (GRIZZ, 2026-11-02: "you don't know that's where you set up the diets").
          <Pressable style={styles.pageButton} onPress={() => onOpenPage(picked)} accessibilityRole="button">
            <Text style={styles.pageTitle}>Diet and meal plan, progress, check-ins ›</Text>
            <Text style={styles.pageDetail}>Set up {(c?.name ?? "their").trim().split(/\s+/)[0]}'s diet and see how they're doing</Text>
          </Pressable>
        ) : null}
        {/* Their signed contract, always one tap away (GRIZZ, 2026-11-05). */}
        <ClientContractFold
          clientId={picked}
          clientName={c?.name ?? "Client"}
          always
          open={contractOpen}
          onToggle={() => setContractOpen((o) => !o)}
          refreshKey={`${plan?.updated_at ?? ""}|${signed[picked]?.id ?? ""}`}
        />
        <View style={{ height: 12 }} />
        <SessionPlanEditor
          clientId={picked}
          clientName={c?.name ?? "Client"}
          plan={plan}
          settings={settings}
          signed={plan && agreementCurrent(signed[picked], plan) ? signed[picked] : null}
          payers={withPlan.filter((x) => x.id !== picked && planOf[x.id].group_size > 1 && !planOf[x.id].paid_by).map((x) => ({ id: x.id, name: x.name }))}
          fromCalendar={regularFromCalendar(sessions, picked)}
          paysFor={withPlan.filter((x) => planOf[x.id].paid_by === picked).map((x) => x.name.split(" ")[0])}
          pairNote={(() => {
            const pr = pairOf(pairs, { clientId: picked });
            if (!pr) return undefined;
            const other = pairSides(pr).find((x) => x.clientId !== picked) ?? pairSides(pr)[1];
            return `👥 Trains with ${firstName(other.name)}: ${money(Number(pr.together), settings?.currency)} together, ${money(Number(pr.alone), settings?.currency)} when one trains alone. ${pr.one_invoice ? `One invoice, ${firstName(pairPayer(pr).name)} pays.` : "Separate invoices."} Change it under 👥 Pairs on the Clients tab.`;
          })()}
          onSaved={onChanged}
        />
        {/* A second way back at the bottom, so there's no scrolling up after making changes (GRIZZ, 2026-11-01). */}
        <Pressable style={[styles.outline, { marginTop: 16 }]} onPress={() => setPicked(null)}>
          <Text style={styles.outlineText}>‹ Back to all clients</Text>
        </Pressable>
      </>
    );
  }
  const currency: BillingCurrency = settings?.currency ?? "ZAR";
  return (
    <>
      {withPlan.length === 0 && notSetUp.length === 0 ? <Text style={styles.helper}>No clients set up for live sessions yet.</Text> : null}
      {notSetUp.map((c) => (
        <Pressable key={c.id} style={[styles.row, { borderLeftColor: themeBg("#F59E0B") }]} onPress={() => setPicked(c.id)}>
          <Text style={styles.rowTitle}>{c.name}</Text>
          <Text style={[styles.meta, { color: themeText("#F59E0B") }]}>
            {regularFromCalendar(sessions, c.id).regular.length
              ? `Not set up yet · ${regularLabel(regularFromCalendar(sessions, c.id).regular)}`
              : "Not set up yet"}
          </Text>
        </Pressable>
      ))}
      {withPlan.map((c) => {
        const p = planOf[c.id];
        const ok = agreementCurrent(signed[c.id], p);
        const cleared = !ok && agreementCurrent(p.agreement_cleared, p);
        return (
          <Pressable key={c.id} style={styles.row} onPress={() => setPicked(c.id)}>
            <Text style={styles.rowTitle}>
              {c.name}
              {p.active ? "" : " · stopped"}
            </Text>
            <Text style={styles.rowBody}>
              {money(Number(p.fee), currency)} · {p.per_week} a week · {policyLabel(p.policy)} · {BILLINGS.find((b) => b.key === p.billing)?.label}
            </Text>
            <Text style={styles.meta}>
              {p.regular.length || !regularFromCalendar(sessions, c.id).regular.length
                ? regularLabel(p.regular)
                : regularLabel(regularFromCalendar(sessions, c.id).regular)}
            </Text>
            {(() => {
              const pr = pairOf(pairs, { clientId: c.id });
              if (pr) return <Text style={styles.meta}>👥 {pairTitle(pr)}{pr.one_invoice && pairPayer(pr).clientId !== c.id ? ` · ${firstName(pairPayer(pr).name)} pays` : ""}</Text>;
              return p.paid_by ? <Text style={styles.meta}>Paid by {clients.find((x) => x.id === p.paid_by)?.name ?? "someone else"}</Text> : null;
            })()}
            <Text style={[styles.meta, { color: themeText(ok ? "#22C55E" : cleared ? "#94A3B8" : "#F59E0B") }]}>{ok ? "Signed" : cleared ? "No signature needed" : "Not signed yet"}</Text>
            {(() => {
              const a = awayOf(aways, { clientId: c.id, name: c.name });
              return a ? <Text style={[styles.meta, { color: themeText("#22C55E") }]}>✈️ Away {awaySpan(a)}</Text> : null;
            })()}
            {holdOf(aways, { clientId: c.id, name: c.name }) ? (
              <Text style={[styles.meta, { color: themeText("#EF4444") }]}>🚫 On hold: not paid</Text>
            ) : null}
            {(() => {
              const st = stopOf(stops, { clientId: c.id, name: c.name });
              return st ? <Text style={[styles.meta, { color: themeText("#EF4444") }]}>🛑 Stopped training from {dayLabel(`${st.from_on}T12:00:00`)}</Text> : null;
            })()}
          </Pressable>
        );
      })}
      {/* Someone who hasn't signed up to the app (GRIZZ, 2026-11-01). */}
      {/* One Add button that asks, instead of two look-alike buttons (critique, 2026-11-04). */}
      {oneOnOne ? (
        <Pressable
          style={styles.button}
          onPress={() =>
            Alert.alert("Add a client", "Do they have the app?", [
              { text: "Cancel", style: "cancel" },
              { text: "Yes, they have it", onPress: () => setShowOthers(true) },
              { text: "No", onPress: () => setAddingPerson(true) },
            ])
          }
        >
          <Text style={styles.buttonText}>＋ Add client</Text>
        </Pressable>
      ) : null}
      <AddDiaryPersonModal
        visible={addingPerson}
        settings={settings}
        onClose={() => setAddingPerson(false)}
        onSaved={(n) => {
          setAddingPerson(false);
          onChanged();
          toast("Added", `${n} is on your calendar every week. You'll find them under "On your calendar, not in the app yet".`);
        }}
      />
      {!oneOnOne || showOthers ? (
        <Pressable style={styles.outline} onPress={() => setShowOthers(!showOthers)}>
          <Text style={styles.outlineText}>{showOthers ? "Hide app clients" : "＋ Set up a client who has the app"}</Text>
        </Pressable>
      ) : null}
      {showOthers && others.length ? <Text style={styles.helper}>Tap who to set up:</Text> : null}
      {showOthers
        ? others.map((c) => (
            <Pressable key={c.id} style={styles.row} onPress={() => setPicked(c.id)}>
              <Text style={styles.rowTitle}>{c.name}</Text>
            </Pressable>
          ))
        : null}
      {showOthers && others.length === 0 ? <Text style={styles.helper}>Every client is set up.</Text> : null}
      {/* Calendar people who aren't app clients: their times and their own price (GRIZZ, 2026-11-01). */}
      {oneOnOne ? <PairsSection pairs={pairs} sessions={sessions} clients={clients} currency={currency} onChanged={onChanged} /> : null}
      {oneOnOne ? (
        <DiaryPeople sessions={sessions} currency={currency} normalFee={settings?.fee ?? null} onChanged={onChanged} aways={aways} onAway={onAway} stops={stops} onStop={onStop} />
      ) : null}
    </>
  );
}

function InvoicesTab({
  plans,
  drafts,
  byId,
  sessions,
  pairs,
  stops,
  onChanged,
}: {
  /** Clients who stopped training (0207): their empty or credit-only drafts leave the list. */
  stops: ClientStop[];
  sessions: LiveSession[];
  /** Pairs (0224): one invoice for a couple, or split. */
  pairs: SessionPair[];
  plans: SessionPlan[];
  drafts: SessionInvoice[];
  byId: Record<string, ClientInfo>;
  onChanged: () => void;
}) {
  const { trainer } = useAuth();
  // From the 28th it opens on next month: paid-in-advance invoices are made
  // then, so trainers get paid on time (GRIZZ, 2026-11-29).
  const [month, setMonth] = useState(() => (new Date().getDate() >= 28 ? shiftMonth(monthStart(new Date()), 1) : monthStart(new Date())));
  const [allRows, setRows] = useState<SessionInvoice[]>([]);
  const [open, setOpen] = useState<SessionInvoice | null>(null);
  const [showStopped, setShowStopped] = useState(false);
  const [busy, setBusy] = useState(false);

  const loadMonth = useCallback(async () => {
    if (!trainer) return;
    const { data } = await supabase.from("session_invoices").select("*").eq("trainer_id", trainer.id).eq("month", month);
    // A draft left empty because someone else pays (a couple on one invoice) isn't shown.
    setRows((data ?? []).filter((r) => !isEmptyDraft(r)));
  }, [trainer, month]);

  useEffect(() => {
    loadMonth();
  }, [loadMonth]);

  const refresh = () => {
    loadMonth();
    onChanged();
  };

  // Everyone who trains gets one, in the app or not (GRIZZ, 2026-11-18:
  // "I need every person training in the 1 on 1 to be invoiced and tracked").
  const namesToBill = useMemo(() => {
    const byKey = new Map<string, string>();
    for (const s of sessions) {
      if (s.client_id || !s.guest_name || s.status === "removed" || monthStart(new Date(s.starts_at)) !== month) continue;
      const k = diaryKey(s.guest_name);
      if (k && !k.includes("???") && !byKey.has(k)) byKey.set(k, s.guest_name.trim());
    }
    return [...byKey.values()];
  }, [sessions, month]);
  const makeAll = async () => {
    setBusy(true);
    let failed = 0;
    for (const p of plans) {
      const { error } = await supabase.rpc("build_session_invoice", { p_client: p.client_id, p_month: month });
      if (error) failed++;
    }
    for (const n of namesToBill) {
      const { error } = await supabase.rpc("build_diary_invoice", { p_name: n, p_month: month });
      if (error) failed++;
    }
    setBusy(false);
    refresh();
    if (failed) Alert.alert("Some didn't work", `${failed} invoice${failed === 1 ? "" : "s"} couldn't be made. Pull down to try again.`);
  };

  // Paid / Not paid straight from the list, as the money comes in (GRIZZ,
  // 2026-11-08: some clients are slow payers). A draft is brought up to date
  // first so what's marked paid is the month as it stands.
  const [paying, setPaying] = useState<string | null>(null);
  const togglePaid = async (inv: SessionInvoice) => {
    setPaying(inv.id);
    const toPaid = inv.status !== "paid";
    let error: { message: string } | null = null;
    // Not sent yet (a draft, or paid without sending): bring it up to date first (0243).
    if (toPaid && !inv.sent_at) {
      ({ error } = await rebuildInvoice(inv));
    }
    if (!error) ({ error } = await supabase.rpc("set_session_invoice_paid", { p_id: inv.id, p_paid: toPaid }));
    setPaying(null);
    if (error) Alert.alert("Couldn't save", error.message);
    refresh();
  };

  const stopped = (inv: SessionInvoice) => isStoppedDraft(inv, stops, sessions);
  const rows = allRows.filter((r) => !stopped(r));
  const stoppedRows = [...drafts.filter((d) => d.month !== month && !isEmptyDraft(d)), ...allRows].filter(stopped);
  const currency = rows[0]?.currency ?? "ZAR";
  const total = rows.reduce((t, r) => t + Number(r.total), 0);
  const paid = rows.filter((r) => r.status === "paid").reduce((t, r) => t + Number(r.total), 0);
  // A couple on one invoice: "Dave & Sharde".
  const name = (inv: SessionInvoice) => invoiceTitle(inv, (inv.client_id ? byId[inv.client_id]?.name : inv.guest_name) ?? "Client");
  const otherDrafts = drafts.filter((d) => d.month !== month && !isEmptyDraft(d) && !stopped(d));

  // Check, then one tap sends them all (GRIZZ, 2026-11-18: "okay, but
  // Trainer needs to check before and give the okay"). Nothing goes out by itself.
  const toSend = [...otherDrafts, ...rows.filter((r) => r.status === "draft")];
  const [sending, setSending] = useState(false);
  const sendAll = () => {
    const outside = toSend.filter((i) => !i.client_id);
    Alert.alert(
      `Send ${toSend.length} invoice${toSend.length === 1 ? "" : "s"}?`,
      `Only if you've checked them. Clients in the app get a notification.${outside.length ? ` ${outside.length} ${outside.length === 1 ? "person isn't" : "people aren't"} in the app: theirs are marked sent, then share them by WhatsApp or email.` : ""}`,
      [
        { text: "Not yet", style: "cancel" },
        {
          text: "Send all",
          onPress: async () => {
            setSending(true);
            const failed: string[] = [];
            const share: string[] = [];
            for (const inv of toSend) {
              const { error } = await supabase.rpc("send_session_invoice", { p_id: inv.id });
              if (error) failed.push(`${name(inv)}: ${error.message}`);
              else if (!inv.client_id) share.push(name(inv));
            }
            setSending(false);
            refresh();
            const sent = toSend.length - failed.length;
            Alert.alert(
              failed.length ? `Sent ${sent}, ${failed.length} not sent` : `Sent ${sent} ✅`,
              [
                failed.length ? `Not sent:\n${failed.join("\n")}` : "",
                share.length ? `Share these by WhatsApp or email (tap each one): ${share.join(", ")}.` : "",
              ]
                .filter(Boolean)
                .join("\n\n") || "Everyone has theirs."
            );
          },
        },
      ]
    );
  };
  // Catch-ups not done in time: decided before invoices go out (GRIZZ, 2026-11-02).
  const owed = sessions.filter((s) => s.charge === "makeup" && !s.makeup_session_id && (s.status === "cancelled" || s.status === "no_show"));

  return (
    <>
      <Text style={styles.helper}>
        Paid-in-advance invoices for next month are made on the 28th (paid-after ones on the 1st) and you get a notification. Check them, then tap Send all. Flip Paid when the money comes in. Not paid by the 14th? Their sessions go on hold by themselves until you flip Paid.
      </Text>
      {toSend.length ? (
        <Pressable style={styles.button} onPress={sendAll} disabled={sending}>
          {sending ? (
            <ActivityIndicator color={themeText("#0F172A")} />
          ) : (
            <Text style={styles.buttonText}>
              ✅ Checked: send all {toSend.length} draft{toSend.length === 1 ? "" : "s"}
            </Text>
          )}
        </Pressable>
      ) : null}
      <CatchUpRows catchUps={owed} name={(s) => (s.client_id ? byId[s.client_id]?.name : s.guest_name) ?? "Client"} onChanged={onChanged} onlyLate />
      {otherDrafts.length ? (
        <>
          <Text style={styles.sectionTitle}>Ready to send</Text>
          {otherDrafts.map((inv) => (
            <InvoiceRow
              key={inv.id}
              inv={inv}
              name={`${name(inv)} · ${monthLabel(inv.month)}`}
              onPress={() => setOpen(inv)}
              onPaid={() => togglePaid(inv)}
              paying={paying === inv.id}
            />
          ))}
        </>
      ) : null}

      <View style={styles.monthRow}>
        <Pressable onPress={() => setMonth(shiftMonth(month, -1))} hitSlop={12}>
          <Text style={styles.arrow}>‹</Text>
        </Pressable>
        <Text style={styles.sectionTitleInline}>{monthLabel(month)}</Text>
        <Pressable onPress={() => setMonth(shiftMonth(month, 1))} hitSlop={12}>
          <Text style={styles.arrow}>›</Text>
        </Pressable>
      </View>
      {rows.length ? (
        <View style={styles.totals}>
          <Text style={styles.totalText}>Invoiced {sessionMoney(total, currency)}</Text>
          <Text style={[styles.totalText, { color: themeText("#22C55E") }]}>Paid {sessionMoney(paid, currency)}</Text>
          <Text style={[styles.totalText, { color: themeText("#F59E0B") }]}>Owed {sessionMoney(total - paid, currency)}</Text>
        </View>
      ) : null}
      {rows.map((inv) => (
        <InvoiceRow
          key={inv.id}
          inv={inv}
          name={name(inv)}
          onPress={() => setOpen(inv)}
          onPaid={() => togglePaid(inv)}
          paying={paying === inv.id}
        />
      ))}
      {plans.length || namesToBill.length ? (
        <Pressable style={styles.outline} onPress={makeAll} disabled={busy}>
          {busy ? (
            <ActivityIndicator color={themeText(BRAND_GOLD)} />
          ) : (
            <Text style={styles.outlineText}>{rows.length ? `Update ${monthLabel(month)}'s drafts` : `Make ${monthLabel(month)}'s invoices now`}</Text>
          )}
        </Pressable>
      ) : (
        <Text style={styles.helper}>Set up a client on the Clients tab first.</Text>
      )}
      {/* Off the list, the totals and Send all, but still here to look up (GRIZZ 2026-12-28). */}
      {stoppedRows.length ? (
        <Pressable style={styles.outline} onPress={() => setShowStopped(!showStopped)}>
          <Text style={styles.outlineText}>
            🛑 Stopped training · {stoppedRows.length} not sent {showStopped ? "⌄" : "›"}
          </Text>
        </Pressable>
      ) : null}
      {showStopped
        ? stoppedRows.map((inv) => (
            <InvoiceRow
              key={inv.id}
              inv={inv}
              name={`${name(inv)} · ${monthLabel(inv.month)}`}
              onPress={() => setOpen(inv)}
              onPaid={() => togglePaid(inv)}
              paying={paying === inv.id}
            />
          ))
        : null}

      <InvoiceModal
        invoice={open}
        pair={open ? invoicePair(pairs, open) : undefined}
        onPairChanged={() => {
          setOpen(null);
          refresh();
        }}
        clientName={open ? name(open) : ""}
        phone={open ? byId[open.client_id ?? ""]?.phone ?? null : null}
        email={open ? byId[open.client_id ?? ""]?.email ?? null : null}
        onClose={() => setOpen(null)}
        onChanged={(inv) => {
          setOpen(inv);
          refresh();
        }}
      />
    </>
  );
}

/** A draft emptied because someone else now pays for them (0224). */
function isEmptyDraft(inv: SessionInvoice) {
  return inv.status === "draft" && inv.lines.length === 0 && Number(inv.total) === 0;
}

/** Bring a draft up to date: an app client's, or a name-only person's (0223). */
function rebuildInvoice(inv: SessionInvoice) {
  return inv.client_id
    ? supabase.rpc("build_session_invoice", { p_client: inv.client_id, p_month: inv.month })
    : supabase.rpc("build_diary_invoice", { p_name: inv.guest_name ?? inv.guest_key ?? "", p_month: inv.month });
}

function InvoiceRow({
  inv,
  name,
  onPress,
  onPaid,
  paying,
}: {
  inv: SessionInvoice;
  name: string;
  onPress: () => void;
  onPaid: () => void;
  paying: boolean;
}) {
  const colour = inv.status === "paid" ? "#22C55E" : inv.status === "sent" ? "#F59E0B" : "#94A3B8";
  const status = inv.settled === "clear" && Number(inv.total) === 0 ? "Cleared: stopped training" : inv.status === "paid" ? "Paid" : inv.status === "sent" ? "Sent · not paid" : "Draft";
  const red = inv.lines.filter((l) => l.kind === "late" || l.kind === "no_show").length;
  const green = inv.lines.filter((l) => l.kind === "notice").length;
  return (
    <Pressable style={[styles.row, { borderLeftColor: themeBg(colour) }]} onPress={onPress}>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={styles.rowTitle}>{name}</Text>
        <Text style={styles.rowTitle}>{sessionMoney(Number(inv.total), inv.currency)}</Text>
      </View>
      <Text style={[styles.meta, { color: themeText(colour) }]}>
        {status}
        {red ? ` · 🔴 ${red}` : ""}
        {green ? ` · 🟢 ${green}` : ""}
        {inv.undecided || inv.unconfirmed ? " · ⚠ needs checking" : ""}
      </Text>
      <View style={styles.paidRow}>
        <Text style={styles.meta}>{inv.status === "paid" ? `Paid${inv.paid_at ? ` ${dayLabel(inv.paid_at)}` : ""}` : "Not paid yet"}</Text>
        {paying ? (
          <ActivityIndicator color={themeText("#22C55E")} />
        ) : (
          <Switch
            value={inv.status === "paid"}
            onValueChange={onPaid}
            trackColor={{ false: themeBg("#334155"), true: themeBg("#22C55E") }}
            accessibilityLabel={`${name} paid`}
          />
        )}
      </View>
    </Pressable>
  );
}

function InvoiceModal({
  invoice,
  pair,
  onPairChanged,
  clientName,
  phone,
  email,
  onClose,
  onChanged,
}: {
  invoice: SessionInvoice | null;
  /** The pair this invoice's person is in (0224): split or put on one invoice. */
  pair?: SessionPair;
  onPairChanged: () => void;
  clientName: string;
  phone: string | null;
  email: string | null;
  onClose: () => void;
  onChanged: (inv: SessionInvoice) => void;
}) {
  const { trainer } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);
  const [showText, setShowText] = useState(false);
  // Changing just this client's invoice (GRIZZ 2026-12-28, 0256).
  const [changing, setChanging] = useState(false);
  const openId = invoice?.id;
  useEffect(() => setChanging(false), [openId]);
  // Catch-ups still owed go on the sent invoice too (GRIZZ 2026-11-30).
  const owed = useCatchUpsOwed(invoice?.trainer_id, invoice?.client_id, invoice?.client_id ? null : invoice?.guest_name);
  // Sum first and last month's rundown in the WhatsApp/email copy too (GRIZZ 2026-12-05).
  const rundown = useInvoiceRundown(invoice);
  if (!invoice) return null;
  const coach = trainer?.business_name?.trim() || trainer?.name || "Your coach";

  const act = async (key: string, fn: () => PromiseLike<{ data: SessionInvoice | null; error: { message: string } | null }>, done?: string) => {
    setBusy(key);
    const { data, error } = await fn();
    setBusy(null);
    if (error || !data) {
      Alert.alert("Couldn't save", error?.message ?? "Please try again.");
      return;
    }
    onChanged(data);
    if (done) toast("Done ✅", done);
  };

  const rebuild = () => act("rebuild", () => rebuildInvoice(invoice));
  // Not in the app: Send marks it sent (it locks); the trainer shares it by WhatsApp or email.
  const inApp = !!invoice.client_id;
  const send = () =>
    Alert.alert(
      inApp ? `Send to ${clientName}?` : `Mark ${clientName}'s invoice as sent?`,
      inApp
        ? "They get a notification and see it in the app under My sessions. After sending, calendar changes go on next month's."
        : `${clientName.split(" ")[0]} isn't in the app, so share it with WhatsApp or Email below. After that, calendar changes go on next month's.`,
      [
      { text: "Back", style: "cancel" },
      {
        text: "Send",
        onPress: () =>
          act(
            "send",
            () => (inApp ? supabase.rpc("send_session_invoice", { p_id: invoice.id }) : supabase.rpc("mark_session_invoice_sent", { p_id: invoice.id })),
            inApp ? `${clientName.split(" ")[0]} has it.` : "Marked as sent."
          ),
      },
    ]);
  // Already sent it on WhatsApp or email: lock it as sent, no notification
  // (GRIZZ 2026-12-07: "it hasn't allowed me to mark it as sent", 0252).
  const markSent = () =>
    Alert.alert(`Mark ${clientName}'s invoice as sent?`, "For when you've already sent it yourself on WhatsApp or email. No notification goes out. After that, calendar changes go on next month's.", [
      { text: "Back", style: "cancel" },
      { text: "Mark as sent", onPress: () => act("marked", () => supabase.rpc("mark_session_invoice_sent", { p_id: invoice.id }), "Marked as sent.") },
    ]);
  // After sharing a draft, ask straight away so it doesn't stay a draft.
  const askAfterShare = () => {
    if (invoice.status !== "draft") return;
    setTimeout(
      () =>
        Alert.alert("Did you send it?", `Mark ${clientName}'s invoice as sent once it's gone. No notification goes out.`, [
          { text: "Not yet", style: "cancel" },
          { text: "Mark as sent", onPress: () => act("marked", () => supabase.rpc("mark_session_invoice_sent", { p_id: invoice.id }), "Marked as sent.") },
        ]),
      1500
    );
  };
  const paid = (p: boolean) => act("paid", () => supabase.rpc("set_session_invoice_paid", { p_id: invoice.id, p_paid: p }));
  // A couple: one invoice (the usual) or split, before sending (GRIZZ, 2026-11-18).
  const setOne = async (one: boolean) => {
    if (!pair) return;
    setBusy("pair");
    const { error } = await supabase.rpc("set_pair_invoice", { p_id: pair.id, p_one: one, p_payer: one ? invoiceSide(pair, invoice) : null });
    setBusy(null);
    if (error) return Alert.alert("Couldn't change it", error.message);
    const [a, b] = pairSides(pair).map((x) => firstName(x.name));
    onPairChanged();
    Alert.alert(
      "Done ✅",
      (one ? `${a} and ${b} are on one invoice now, each session still listed with its own price.` : `${a} and ${b} each have their own draft now. Find them in the list.`) +
        (invoice.extras?.length ? "\n\nAmounts you added yourself stay on the invoice you added them to, so check both." : "")
    );
  };
  const payTo = eftRows(trainer?.eft_details);
  const catchUpsOwed = owed?.length ?? 0;
  const sum = sumRows(invoiceSum(invoice, catchUpsOwed), invoice.month, invoice.currency);
  const rundownText = rundown
    ? { month: rundown.month, rows: rundownRows(rundown.sessions, rundown.catchUps, invoice, { names: rundown.names, who: "client" }) }
    : undefined;
  const whatsappText = invoiceText(invoice, clientName, coach, { style: "whatsapp", payTo, catchUpsOwed, sum, rundown: rundownText });
  const whatsapp = () => {
    const text = whatsappText;
    const digits = whatsappDigits(phone);
    if (digits) Linking.openURL(`https://wa.me/${digits}?text=${encodeURIComponent(text)}`);
    else Share.share({ message: text });
    askAfterShare();
  };
  const sendEmail = () => {
    const text = invoiceText(invoice, clientName, coach, { style: "email", payTo, catchUpsOwed, sum, rundown: rundownText });
    const subject = `Invoice for ${monthLabel(invoice.month)} sessions · ${coach}`;
    Linking.openURL(`mailto:${email ?? ""}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`).catch(() =>
      Share.share({ message: text })
    );
    askAfterShare();
  };

  return (
    <Modal visible animationType="slide" transparent onRequestClose={changing ? () => setChanging(false) : onClose}>
      <KeyboardSafe>
      <View style={styles.backdrop}>
        <ScrollView key={changing ? "change" : "invoice"} style={styles.sheet} contentContainerStyle={{ paddingBottom: 28 }} keyboardShouldPersistTaps="handled">
          {changing ? (
            <ChangeInvoice invoice={invoice} clientName={clientName} rundown={rundown} onChanged={onChanged} onBack={() => setChanging(false)} />
          ) : (
          <>
          <Text style={styles.rowTitle}>{clientName}</Text>
          {/* Buttons first, so Send is never below a long invoice (GRIZZ 2026-12-01: "not showing a sent button"). */}
          <View style={{ gap: 8, marginTop: 8, marginBottom: 14 }}>
            {invoice.status === "draft" ? (
              <>
                <Pressable style={styles.button} onPress={send} disabled={!!busy}>
                  {busy === "send" ? (
                    <ActivityIndicator color={themeText("#0F172A")} />
                  ) : (
                    <Text style={styles.buttonText}>{inApp ? `Send to ${clientName.split(" ")[0]}` : "Mark as sent"}</Text>
                  )}
                </Pressable>
                {inApp ? (
                  <Pressable style={styles.outline} onPress={markSent} disabled={!!busy}>
                    {busy === "marked" ? (
                      <ActivityIndicator color={themeText(BRAND_GOLD)} />
                    ) : (
                      <Text style={styles.outlineText}>Sent it on WhatsApp or email? Mark as sent</Text>
                    )}
                  </Pressable>
                ) : null}
                {pair ? (
                  <Pressable style={styles.outline} onPress={() => setOne(!pair.one_invoice)} disabled={!!busy}>
                    {busy === "pair" ? (
                      <ActivityIndicator color={themeText(BRAND_GOLD)} />
                    ) : (
                      <Text style={styles.outlineText}>
                        {pair.one_invoice
                          ? `✂️ Split: separate invoices for ${pairTitle(pair)}`
                          : `👥 One invoice for ${pairTitle(pair)}, ${clientName.split(" ")[0]} pays`}
                      </Text>
                    )}
                  </Pressable>
                ) : null}
              </>
            ) : null}
            <Pressable style={styles.outline} onPress={() => setChanging(true)} disabled={!!busy}>
              <Text style={styles.outlineText}>✏️ Change this invoice</Text>
            </Pressable>
            {/* Paid but never sent still updates (GRIZZ, 2026-11-29: the amount didn't change until he flipped Paid off and on). */}
            {!invoice.sent_at ? (
              <Pressable style={styles.outline} onPress={rebuild} disabled={!!busy}>
                {busy === "rebuild" ? <ActivityIndicator color={themeText(BRAND_GOLD)} /> : <Text style={styles.outlineText}>Update with my latest changes</Text>}
              </Pressable>
            ) : null}
            <View style={styles.actions}>
              <Pressable style={[styles.outline, { flex: 1, marginTop: 0 }]} onPress={whatsapp}>
                <Text style={styles.outlineText}>WhatsApp</Text>
              </Pressable>
              <Pressable style={[styles.outline, { flex: 1, marginTop: 0 }]} onPress={sendEmail}>
                <Text style={styles.outlineText}>Email</Text>
              </Pressable>
            </View>
            <Text style={styles.meta}>Sends a neat copy of this invoice, with your bank details, to {clientName.split(" ")[0]}.</Text>
            {invoice.status === "paid" ? (
              <Pressable style={styles.outline} onPress={() => paid(false)} disabled={!!busy}>
                <Text style={styles.outlineText}>Mark as not paid</Text>
              </Pressable>
            ) : (
              <Pressable style={styles.outline} onPress={() => paid(true)} disabled={!!busy}>
                <Text style={styles.outlineText}>✅ Mark as paid</Text>
              </Pressable>
            )}
          </View>
          {/* Shown as it will be sent (GRIZZ 2026-12-05): the client's view, then the exact WhatsApp message. */}
          <Text style={styles.meta}>This is how {clientName.split(" ")[0]} will see it:</Text>
          <SessionInvoiceView invoice={invoice} who="trainer" />
          <Pressable style={[styles.outline, { marginTop: 12 }]} onPress={() => setShowText(!showText)}>
            <Text style={styles.outlineText}>{showText ? "Hide the WhatsApp message ⌄" : "💬 See the WhatsApp message ›"}</Text>
          </Pressable>
          {showText ? (
            <View style={styles.waBox}>
              <Text style={styles.waText}>{whatsappText.replace(/\*/g, "")}</Text>
            </View>
          ) : null}
          <Pressable style={styles.closeRow} onPress={onClose}>
            <Text style={styles.closeText}>Close</Text>
          </Pressable>
          </>
          )}
          <SafeBottom />
        </ScrollView>
      </View>
      </KeyboardSafe>
    </Modal>
  );
}

const SETUP_STEPS = ["Fee", "Length", "Your day", "Contract"] as const;

function SetupTab({ settings, onSaved }: { settings: SessionSettings | null; onSaved: (s: SessionSettings) => void }) {
  const { trainer } = useAuth();
  const [fee, setFee] = useState(settings?.fee != null ? String(settings.fee) : "");
  const [currency, setCurrency] = useState<BillingCurrency>(settings?.currency ?? (trainer?.client_prices?.currency === "USD" ? "USD" : "ZAR"));
  const [billing, setBilling] = useState<SessionSettings["billing"]>(settings?.billing ?? "advance");
  const [policy, setPolicy] = useState<SessionSettings["policy"]>(settings?.policy ?? "24h");
  const [minutes, setMinutes] = useState(settings?.minutes ?? 60);
  const [customMinutes, setCustomMinutes] = useState("");
  const [dayStart, setDayStart] = useState(cleanTime(settings?.day_start) ?? "05:00");
  const [dayEnd, setDayEnd] = useState(cleanTime(settings?.day_end) ?? "20:00");
  const [agreement, setAgreement] = useState(settings?.agreement_text ?? AGREEMENT_TEMPLATE);
  // GRIZZ 2026-11-19: the fill-in contract (wording written out, tap the
  // numbers). Wording a trainer typed out before stays until they switch.
  const [choices, setChoices] = useState<ContractChoices>(contractChoices(settings?.agreement_choices) ?? DEFAULT_CONTRACT);
  const [ownWording, setOwnWording] = useState(!!settings?.agreement_text?.trim() && !contractChoices(settings?.agreement_choices));
  const contractText = ownWording ? agreement : buildAgreement(choices);
  const [preview, setPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  // Tap-through steps, one thing at a time (app review, GRIZZ 2026-12-21).
  const [step, setStep] = useState(0);
  useStepBack(step > 0, () => setStep((n) => Math.max(0, n - 1)));
  const coach = trainer?.business_name?.trim() || trainer?.name || "Your coach";

  const save = async () => {
    if (!trainer) return;
    const amount = fee.trim() ? Number(fee.replace(",", ".").replace(/[^\d.]/g, "")) : null;
    if (amount !== null && Number.isNaN(amount)) {
      Alert.alert("Check the fee", "Type a number, like 350.");
      return;
    }
    const start = cleanTime(dayStart);
    const end = cleanTime(dayEnd);
    if (!start || !end || end <= start) {
      Alert.alert("Check your day", "Type the first session time and the end of your day, like 05:10 and 20:00.");
      return;
    }
    setSaving(true);
    const { data, error } = await supabase
      .from("session_settings")
      .upsert({
        trainer_id: trainer.id,
        fee: amount,
        currency,
        billing,
        policy,
        minutes,
        day_start: start,
        day_end: end,
        // The standard contract is kept as null, so later wording fixes in the app reach it.
        ...(ownWording
          ? { agreement_text: agreement.trim() && agreement.trim() !== AGREEMENT_TEMPLATE.trim() ? agreement.trim() : null, agreement_choices: null }
          : sameContract(choices, DEFAULT_CONTRACT)
            ? { agreement_text: null, agreement_choices: null }
            : { agreement_text: buildAgreement(choices), agreement_choices: choices }),
        time_zone: phoneTimeZone(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();
    setSaving(false);
    if (error || !data) {
      Alert.alert("Couldn't save", error?.message ?? "Please try again.");
      return;
    }
    onSaved(data);
    toast("Saved ✅", "New clients start with these. You can change any client's own deal on the Clients tab.");
  };

  return (
    <>
      <Text style={styles.helper}>Your normal deal. Each client starts with it, and you can change it for anyone on the Clients tab.</Text>
      <View style={styles.stepTabs}>
        {SETUP_STEPS.map((label, i) => (
          <Pressable key={label} style={[styles.stepTab, step === i && styles.stepTabOn]} onPress={() => setStep(i)} accessibilityRole="tab" accessibilityState={{ selected: step === i }}>
            <Text style={[styles.stepTabText, step === i && styles.stepTabTextOn]}>{i + 1}. {label}</Text>
          </Pressable>
        ))}
      </View>
      {step === 0 && (
      <>
      <Text style={styles.label}>Normal fee per session</Text>
      <View style={styles.chips}>
        {(["ZAR", "USD"] as BillingCurrency[]).map((c) => (
          <Pressable key={c} style={[styles.chip, currency === c && styles.chipOn]} onPress={() => setCurrency(c)}>
            <Text style={[styles.chipText, currency === c && styles.chipTextOn]}>{c === "ZAR" ? "Rand (R)" : "Dollar ($)"}</Text>
          </Pressable>
        ))}
      </View>
      <TextInput style={styles.input} value={fee} onChangeText={setFee} keyboardType="decimal-pad" placeholder="350" placeholderTextColor="#64748B" />

      </>
      )}
      {step === 1 && (
      <>
      <Text style={styles.label}>How long is a session?</Text>
      <View style={styles.chips}>
        {[...new Set([...SESSION_LENGTHS, minutes])].sort((a, b) => a - b).map((m) => (
          <Pressable key={m} style={[styles.chip, minutes === m && styles.chipOn]} onPress={() => setMinutes(m)}>
            <Text style={[styles.chipText, minutes === m && styles.chipTextOn]}>{m} min</Text>
          </Pressable>
        ))}
      </View>
      <TextInput
        style={styles.input}
        value={customMinutes}
        onChangeText={(v) => {
          setCustomMinutes(v);
          const n = Number(v);
          if (n >= 15 && n <= 180) setMinutes(Math.round(n));
        }}
        keyboardType="number-pad"
        placeholder="Other length in minutes, e.g. 55"
        placeholderTextColor="#64748B"
        maxLength={3}
      />

      </>
      )}
      {step === 2 && (
      <>
      <Text style={styles.label}>Your day</Text>
      <View style={styles.dayRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.meta}>First session at</Text>
          <TimeInput style={styles.input} value={dayStart} onChangeText={setDayStart} placeholder="05:10" placeholderTextColor="#64748B" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.meta}>Last one ends by</Text>
          <TimeInput style={styles.input} value={dayEnd} onChangeText={setDayEnd} placeholder="20:00" placeholderTextColor="#64748B" />
        </View>
      </View>
      <Text style={styles.meta}>
        Booking times follow on from each other: with {minutes}-minute sessions from {cleanTime(dayStart) ?? "05:00"} you get{" "}
        {[0, 1, 2].map((i) => {
          const start = cleanTime(dayStart) ?? "05:00";
          const t = Number(start.slice(0, 2)) * 60 + Number(start.slice(3)) + i * minutes;
          return `${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
        }).join(", ")}
        ... A session booked at another time starts a new run straight after it.
      </Text>

      </>
      )}
      {step === 3 && (
      <>
      <Text style={styles.label}>Your session contract</Text>
      <Text style={styles.meta}>Each client reads it and signs with a tick, their name and the date.</Text>
      {ownWording ? (
        <>
          <View style={styles.notice}>
            <Text style={styles.noticeText}>
              You typed out your own wording before. The new contract has all the wording written for you: you only tap the numbers, like your notice period and deposit.
            </Text>
          </View>
          <Pressable style={styles.button} onPress={() => setOwnWording(false)}>
            <Text style={styles.buttonText}>Use the new fill-in contract</Text>
          </Pressable>
          <Text style={styles.meta}>Or keep editing your own wording:</Text>
          <TextInput
            style={[styles.input, { minHeight: 220, textAlignVertical: "top", fontSize: 14 }]}
            value={agreement}
            onChangeText={setAgreement}
            multiline
            maxLength={10000}
          />
          <Text style={styles.meta}>
            Words in {"{ }"} are filled in for each client: {AGREEMENT_WORDS.map((w) => `${w.word} ${w.means}`).join("; ")}.
          </Text>
        </>
      ) : (
        <ContractEditor
          choices={choices}
          onChange={setChoices}
          billing={billing}
          onBilling={setBilling}
          policy={policy}
          onPolicy={setPolicy}
          phone={trainer?.phone}
        />
      )}
      <View style={styles.actions}>
        <Pressable onPress={() => setPreview(!preview)}>
          <Text style={styles.link}>{preview ? "Hide what the client sees" : "See it as your client will"}</Text>
        </Pressable>
        {!ownWording && !sameContract(choices, DEFAULT_CONTRACT) ? (
          <Pressable onPress={() => setChoices(DEFAULT_CONTRACT)}>
            <Text style={styles.link}>Back to the standard contract</Text>
          </Pressable>
        ) : null}
      </View>
      {preview ? (
        <Text style={styles.agreement}>
          {fillAgreement(contractText, {
            coach,
            client: "Sarah Jacobs",
            fee: fee ? money(Number(fee) || 0, currency) : "R750",
            policy,
            billing,
            minutes,
            regular: [
              { weekday: 1, time: "05:50" },
              { weekday: 3, time: "05:50" },
              { weekday: 5, time: "05:50" },
            ],
            contact: trainer?.phone,
          })}
        </Text>
      ) : null}

      </>
      )}

      {step < SETUP_STEPS.length - 1 && (
        <Pressable style={styles.button} onPress={() => setStep(step + 1)}>
          <Text style={styles.buttonText}>Next: {SETUP_STEPS[step + 1]} ›</Text>
        </Pressable>
      )}
      {/* First time: Save at the end. Changing a saved deal: Save on any step. */}
      {(step === SETUP_STEPS.length - 1 || settings) && (
        <Pressable style={step === SETUP_STEPS.length - 1 ? styles.button : styles.outline} onPress={save} disabled={saving}>
          {saving ? (
            <ActivityIndicator color={themeText(step === SETUP_STEPS.length - 1 ? "#0F172A" : BRAND_GOLD)} />
          ) : (
            <Text style={step === SETUP_STEPS.length - 1 ? styles.buttonText : styles.outlineText}>Save</Text>
          )}
        </Pressable>
      )}
    </>
  );
}

const styles = themedStyles({
  waBox: { backgroundColor: "#0B3B32", borderRadius: 10, padding: 12, marginTop: 8 },
  waText: { color: "#E2E8F0", fontSize: 13, lineHeight: 19 },
  paidRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 6 },
  container: { flex: 1, backgroundColor: "#0F172A" },
  helper: { color: "#94A3B8", fontSize: 14, lineHeight: 20, marginTop: 4, marginBottom: 6 },
  label: { color: BRAND_GOLD, fontSize: 13, fontWeight: "700", marginTop: 16, marginBottom: 4 },
  sectionTitle: { color: "#fff", fontSize: 18, fontWeight: "700", marginTop: 16, marginBottom: 8 },
  sectionTitleInline: { color: "#fff", fontSize: 18, fontWeight: "700" },
  back: { color: BRAND_GOLD, fontWeight: "700", fontSize: 15 },
  link: { color: BRAND_GOLD, fontWeight: "700", fontSize: 14, marginTop: 10 },
  agreement: { color: "#CBD5E1", fontSize: 13, lineHeight: 19, backgroundColor: "#1E293B", borderRadius: 10, padding: 12, marginTop: 8 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 },
  chip: { backgroundColor: "#1E293B", borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, borderWidth: 1, borderColor: "#334155" },
  time: { backgroundColor: "#1E293B", borderRadius: 8, width: 64, alignItems: "center", paddingVertical: 8, borderWidth: 1, borderColor: "#334155" },
  chipOn: { backgroundColor: BRAND_GOLD, borderColor: BRAND_GOLD },
  chipText: { color: "#CBD5E1", fontWeight: "600", fontSize: 14 },
  chipTextOn: { color: "#0F172A" },
  input: { backgroundColor: "#1E293B", color: "#fff", borderRadius: 10, padding: 12, fontSize: 15, marginTop: 6, borderWidth: 1, borderColor: "#334155" },
  row: { backgroundColor: "#1E293B", borderRadius: 10, padding: 12, marginBottom: 8, borderLeftWidth: 4, borderLeftColor: "#334155" },
  rowTitle: { color: "#fff", fontSize: 15, fontWeight: "700" },
  // Open slots in bright green so the coach sees his openings at a glance (GRIZZ, 2026-11-02).
  awayButton: { borderColor: "#22C55E", backgroundColor: "#14532D" },
  awayText: { color: "#4ADE80", fontSize: 13, fontWeight: "600", marginTop: 3 },
  stopButton: { borderWidth: 1, borderColor: "#EF4444", borderRadius: 8, paddingHorizontal: 14, paddingVertical: 10, alignItems: "center", marginBottom: 12 },
  stopOn: { backgroundColor: "rgba(239,68,68,0.15)" },
  stopText: { color: "#EF4444", fontWeight: "700", fontSize: 14 },
  coachOffRow: { backgroundColor: "#0C2A3D", borderWidth: 2, borderColor: "#3B82F6", borderLeftWidth: 6, borderLeftColor: "#3B82F6", paddingVertical: 8 },
  coachOffTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 8 },
  coachOffText: { color: "#93C5FD", fontSize: 14, fontWeight: "800" },
  coachOffMeta: { color: "#CBD5E1", fontSize: 13, marginTop: 3 },
  dayLost: { paddingVertical: 12 },
  dayLostTitle: { color: "#fff", fontSize: 15, fontWeight: "700", flexShrink: 1 },
  dayLostBig: { color: "#fff", fontSize: 24, fontWeight: "800" },
  openRow: { backgroundColor: "#14532D", borderWidth: 2, borderColor: "#22C55E", borderLeftWidth: 6, borderLeftColor: "#22C55E", paddingVertical: 8 },
  openText: { color: "#4ADE80", fontSize: 14, fontWeight: "800" },
  rowBody: { color: "#CBD5E1", fontSize: 14, marginTop: 4 },
  rowKind: { fontSize: 13, fontWeight: "600", marginTop: 3 },
  meta: { color: "#64748B", fontSize: 12, marginTop: 6, lineHeight: 17 },
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10, marginTop: 8 },
  smallButton: { backgroundColor: BRAND_GOLD, borderRadius: 8, paddingHorizontal: 16, paddingVertical: 9, minWidth: 90, alignItems: "center" },
  smallButtonText: { color: "#0F172A", fontWeight: "700", fontSize: 14 },
  signRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8 },
  signButton: { backgroundColor: BRAND_GOLD, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8, alignItems: "center" },
  signClear: { borderWidth: 1, borderColor: BRAND_GOLD, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7, alignItems: "center" },
  nameInput: { backgroundColor: "#F8FAFC", color: "#0F172A", borderRadius: 10, padding: 10, fontSize: 15, marginTop: 10 },
  button: { backgroundColor: BRAND_GOLD, borderRadius: 10, padding: 14, alignItems: "center", marginTop: 16 },
  buttonText: { color: "#0F172A", fontWeight: "800", fontSize: 15 },
  pageButton: { backgroundColor: "#14532D", borderWidth: 1, borderColor: "#22C55E", borderRadius: 10, paddingVertical: 12, paddingHorizontal: 14, marginTop: 8, marginBottom: 12 },
  pageTitle: { color: "#4ADE80", fontWeight: "800", fontSize: 15 },
  pageDetail: { color: "#BBF7D0", fontSize: 13, marginTop: 2 },
  outline: { borderWidth: 1, borderColor: BRAND_GOLD, borderRadius: 10, padding: 11, alignItems: "center", marginTop: 8 },
  outlineText: { color: BRAND_GOLD, fontWeight: "700", fontSize: 14 },
  notice: { backgroundColor: "#3B2F0B", borderRadius: 10, padding: 12, marginBottom: 8 },
  noticeText: { color: "#FDE68A", fontSize: 14, lineHeight: 20 },
  dayNav: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 16, marginBottom: 4 },
  monthRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 18, marginBottom: 8 },
  arrow: { color: BRAND_GOLD, fontSize: 28, fontWeight: "700", paddingHorizontal: 12 },
  dayRow: { flexDirection: "row", gap: 12 },
  tickRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6 },
  tick: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: BRAND_GOLD, alignItems: "center", justifyContent: "center" },
  tickOn: { backgroundColor: BRAND_GOLD },
  tickMark: { color: "#0F172A", fontWeight: "900" },
  tickText: { color: "#fff", fontSize: 15 },
  totals: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", columnGap: 12, rowGap: 4, backgroundColor: "#1E293B", borderRadius: 10, padding: 12, marginBottom: 8 },
  totalText: { color: "#fff", fontSize: 13, fontWeight: "700" },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
  sheet: { backgroundColor: "#0F172A", borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 20, maxHeight: "92%" },
  closeRow: { padding: 12, alignItems: "center", marginTop: 8 },
  closeText: { color: "#94A3B8", fontWeight: "700", fontSize: 15 },
  smallOutline: { flex: 1, borderWidth: 1, borderColor: BRAND_GOLD, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 4, alignItems: "center" },
  smallOutlineText: { color: BRAND_GOLD, fontWeight: "700", fontSize: 13 },
  stepTabs: { flexDirection: "row", gap: 6, marginTop: 8 },
  stepTab: { flex: 1, borderRadius: 8, paddingVertical: 8, alignItems: "center", backgroundColor: "#1E293B", borderWidth: 1, borderColor: "#334155" },
  stepTabOn: { backgroundColor: BRAND_GOLD, borderColor: BRAND_GOLD },
  stepTabText: { color: "#CBD5E1", fontSize: 12, fontWeight: "700" },
  stepTabTextOn: { color: "#0F172A" },
});
