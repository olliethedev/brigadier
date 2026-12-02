import { DarkTheme, NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator, type NativeStackNavigationOptions } from "@react-navigation/native-stack";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Animated, Text, useWindowDimensions, View } from "react-native";
import { statusWords } from "../../../app/shared/rows";
import { TERMINAL_WORDS } from "../../../app/shared/terminal";
import { CHAT_TAB_WORDS } from "../../../app/shared/words";
import { Archive, SidebarError } from "../../../app/ui/src/icons";
import { Spin } from "../compose/motion";
import { BrigadierMark } from "../../../app/ui/src/onboarding/mark";
import { headingUnder, Sessions, showing } from "../lists/Sessions";
import { ProjectBadge } from "../lists/rows";
import { namesOf } from "../macs/Macs";
import type { Mac } from "../../modules/link";
import { Drawer, type Paired, reopen } from "./Drawer";
import { rewindsOf } from "../sheets/Sheets";
import { sheet } from "../sheets/open";
import { lostRewinds } from "../rewind/Rewind";
import { Start } from "../start/Start";
import { StateDot } from "../StateDot";
import { color, radius, space, text, touch } from "../theme";
import { Thread } from "../thread/Thread";
import { type At as SettingsAt, Settings } from "../settings/Settings";
import { Glass } from "../Glass";
import { barIcon } from "../desk";
import { focus } from "../link";
import { closeThread, lists, openThread, thread } from "./mac";

export type Screens = { sessions: undefined; thread: { id: string; title: string; mac?: string }; start: { project?: string; folder?: string; name: string }; settings: { at?: SettingsAt; inner?: boolean } };
const Stack = createNativeStackNavigator<Screens>();

const theme = { ...DarkTheme, colors: { ...DarkTheme.colors, background: color.background, card: color.background, text: color.foreground, border: color.border, primary: color.primary } };

/** A signed-in Mac: its sessions, a session's thread and a new chat. */
/** `open`: a screen to start on (simulator screenshots only). */
export function MacScreens({ name, paired, onConnect, onForget, onAdd, open }: { name: string; paired: Paired; onConnect: (mac: Mac) => void; onForget: (mac: Mac) => void; onAdd: () => void; open?: "thread" | "start" }) {
  // Back from a page the drawer opened (or from Add a computer, which leaves these screens) opens it again [D60].
  const [onList, setOnList] = useState(true);
  const [drawer, setDrawer] = useState(() => {
    const back = reopen.get();
    reopen.set(false);
    return back;
  });
  // What the list shows, its large heading: one computer's name, or All computers once there are several [phone-polish D30, D31, D55].
  const pc = useSyncExternalStore(showing.subscribe, showing.get);
  const names = namesOf(paired.macs);
  const named = pc !== "all" ? (names[pc] ?? name) : paired.macs.length > 1 ? `All computers` : (names[paired.macs[0]?.pk ?? ""] ?? name);
  return (
    <Drawer open={drawer} edge={onList} onOpen={() => setDrawer(true)} onClose={() => setDrawer(false)} paired={paired} onConnect={onConnect} onForget={onForget} onAdd={onAdd}>
    <NavigationContainer theme={theme} onStateChange={(state) => setOnList(!state || state.index === 0)}>
      <Stack.Navigator initialRouteName={open ?? "sessions"} screenOptions={{ headerShadowVisible: false, headerBackButtonDisplayMode: "minimal" }}>
        <Stack.Screen
          name="sessions"
          listeners={{ focus: () => reopen.get() && (reopen.set(false), setDrawer(true)) }}
          options={{
            title: "Brigadier",
            // The app's mark and name centred, as Claude's and Codex's, what the list shows under them; the bar glass on
            // iOS 26 (transparent, the list scrolling under it).
            headerTitle: () => <ListTitle named={named} />,
            headerTransparent: true,
            // The computer button opens the drawer (which computers the list shows, and each one's connection); the
            // list sets the bar's right (View and Settings).
            unstable_headerLeftItems: () => [{ type: "button", label: "Your computers", icon: barIcon("Desktop"), onPress: () => setDrawer(true) }],
          }}
        >
          {({ navigation }) => (
            <Sessions
              heading={named}
              onOpen={(row) => {
                openThread(row.id, row.mac);
                navigation.navigate("thread", { id: row.id, title: row.title, mac: row.mac });
              }}
              onFork={(row) => {
                openThread(row.id, row.mac);
                navigation.navigate("thread", { id: row.id, title: row.title, mac: row.mac });
                sheet.set({ id: row.id, kind: "fork" });
              }}
              onNew={(project) => {
                focus(project.mac);
                navigation.navigate("start", { project: project.id, name: project.name });
              }}
              onChat={() => navigation.navigate("start", { name: "" })}
            />
          )}
        </Stack.Screen>
        <Stack.Screen name="thread" component={Thread} initialParams={open === "thread" ? { id: "s1", title: "Fix the failing login test" } : undefined} options={({ route, navigation }) => ({ title: route.params?.title ?? "", headerTitle: () => (route.params?.id ? <ChatTitle id={route.params.id} title={route.params.title} setOptions={navigation.setOptions} /> : null) })} listeners={{ beforeRemove: closeThread }} />
        <Stack.Screen name="start" options={{ title: "New chat", headerTransparent: true }} initialParams={open === "start" ? { project: "p1", name: "brigadier" } : undefined}>
          {({ navigation, route }) => (
            <Start
              // Another project is another draft: the page is made again for it.
              key={route.params.project ?? route.params.folder ?? ""}
              project={route.params.project}
              folder={route.params.folder}
              name={route.params.name}
              onProject={(picked) => navigation.setParams({ project: picked?.id, folder: undefined, name: picked?.name ?? "" })}
              onStarted={(id, title) => {
                openThread(id);
                navigation.replace("thread", { id, title });
              }}
            />
          )}
        </Stack.Screen>
        {/* Edgeless: no band in the bar, the page's name its title beside the floating back, the rows fading under them [D52 D62]. */}
        <Stack.Screen name="settings" options={{ title: "Settings", headerTransparent: true, scrollEdgeEffects: { top: "hidden", bottom: "hidden" } }}>
          {({ navigation, route }) => <Settings computers={names} at={route.params?.at} inner={route.params?.inner} go={(at) => navigation.push("settings", { at, inner: true })} />}
        </Stack.Screen>
      </Stack.Navigator>
    </NavigationContainer>
    </Drawer>
  );
}

/**
 * The list's title in a glass capsule as tall as the bar's buttons [phone-polish D44, D62]: the mark and Brigadier; once the list's
 * large heading (what it shows) scrolls under the bar, that name takes its place, as iOS's large title turns inline [D55].
 */
// Out of the flow, centred on the one shown.
const st = { over: { position: "absolute", left: -400, right: -400, textAlign: "center", justifyContent: "center" } } as const;

function ListTitle({ named }: { named: string }) {
  const under = useSyncExternalStore(headingUnder.subscribe, headingUnder.get);
  const at = useRef(new Animated.Value(under ? 1 : 0)).current;
  useEffect(() => Animated.timing(at, { toValue: under ? 1 : 0, duration: 200, useNativeDriver: true }).start(), [under]);
  const slide = (from: number) => ({ opacity: from ? at : at.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }), transform: [{ translateY: at.interpolate({ inputRange: [0, 1], outputRange: from ? [6, 0] : [0, -6] }) }] });
  return (
    <Glass style={{ borderRadius: 999, paddingLeft: 14, paddingRight: 18, height: touch, justifyContent: "center", overflow: "hidden" }}>
      {/* Both on one line's place; the capsule fits the one shown, the other fading over it. */}
      <View accessible accessibilityRole="header" accessibilityLabel={under ? named : "Brigadier"} style={{ alignItems: "center" }}>
        <Animated.View style={[{ flexDirection: "row", alignItems: "center", gap: 6, height: 20 }, under && st.over, slide(0)]}>
          <BrigadierMark className="size-5 text-foreground" />
          <Text style={{ fontSize: 15, fontWeight: "600", color: color.foreground }}>Brigadier</Text>
        </Animated.View>
        <Animated.Text style={[{ fontSize: 15, lineHeight: 20, fontWeight: "600", color: color.foreground }, !under && st.over, slide(1)]} numberOfLines={1}>{named}</Animated.Text>
      </View>
    </Glass>
  );
}

/**
 * The thread's header as the desktop's lone chat tab draws it (shell/chat-tab.tsx, plain): its project's badge, a chat's
 * bubble, the amber ring when it failed or Archive's box; its title, white; then its "…" just after it, the spinner in
 * its square while it works [D196 D200 D287]. iOS centres it, with the back button at the start.
 */
function ChatTitle({ id, title, setOptions }: { id: string; title: string; setOptions: (options: NativeStackNavigationOptions) => void }) {
  const { rows, projects } = useSyncExternalStore(lists.subscribe, lists.get);
  useThreadMenu(id, setOptions);
  const { width } = useWindowDimensions();
  const row = rows.find((each) => each.id === id);
  const archived = Boolean(row?.archived);
  // A start Rust hasn't titled yet shows no name for the moment until its title lands [D102].
  const named = (row ? row.title : title) || (row?.state === "starting" ? "" : CHAT_TAB_WORDS.untitled);
  const words = row ? statusWords(row) : null;
  const working = row?.mark === "working" && !archived;
  const icon = archived ? (
    <Archive className="size-icon-md" />
  ) : row?.mark === "amber" ? (
    <View style={{ transform: [{ rotate: "180deg" }] }}><SidebarError className="size-icon-md text-warning" /></View>
  ) : (
    <ProjectBadge project={projects.find((each) => each.id === row?.project)} />
  );
  const project = projects.find((each) => each.id === row?.project);
  const under = archived ? "Archived" : [project?.name, working ? "Working…" : row?.mark === "amber" ? words : null].filter(Boolean).join(" · ");
  return (
    // A glass capsule between the bar's round buttons: the title, and under it its project and what it's doing.
    <Glass style={{ maxWidth: width - 2 * (touch + space(6)), borderRadius: 999, paddingHorizontal: 16, height: touch, justifyContent: "center", alignItems: "center" }}>
      <Text accessibilityRole="header" accessibilityLabel={archived ? `${named} (Archived)` : [named, words].filter(Boolean).join(" · ")} style={{ fontSize: 15, fontWeight: "600", color: color.foreground }} numberOfLines={1}>
        {named}
      </Text>
      {under ? <Text style={{ fontSize: 12, color: color.mutedForeground }} numberOfLines={1}>{under}</Text> : null}
    </Glass>
  );
}

/** What the ⋯ menu's sheets are, in its order, each with its symbol. */
const SHEETS = [
  ["Changes", "Compare", "changes"],
  ["Files", "Folder", "files"],
  ["Notes", "StickyNote", "notes"],
  [TERMINAL_WORDS.name, "Dock", "terminals"],
  ["Background", "Clock", "background"],
  ["Site preview", "Globe", "sites"],
  ["Plan", "Tasks", "plan"],
  ["Pull requests", "PullRequestOpen", "prs"],
  ["Sources", "Link", "sources"],
] as const;

/**
 * The thread's ⋯ as iOS's own menu, what the bottom one (Sheets.tsx SessionMenu) holds: the sheets, then Fork, and
 * Rewind's messages under it. It's set again whenever what Rewind lists changes.
 */
function useThreadMenu(id: string, setOptions: (options: NativeStackNavigationOptions) => void) {
  const key = () => JSON.stringify(rewindsOf(id).map((each) => [each.key, each.title]));
  const rewinds = useSyncExternalStore(thread.subscribe, key);
  const lost = useSyncExternalStore(lostRewinds.subscribe, key);
  useLayoutEffect(() => {
    const back = rewindsOf(id);
    setOptions({
      unstable_headerRightItems: () => [
        {
          type: "menu",
          label: CHAT_TAB_WORDS.actions,
          icon: barIcon("DotsHorizontal"),
          menu: {
            items: [
              ...SHEETS.map(([label, icon, kind]) => ({ type: "action" as const, label, icon: barIcon(icon), onPress: () => sheet.set({ kind, id }) })),
              {
                type: "submenu",
                label: "",
                inline: true,
                items: [
                  { type: "action", label: "Fork", icon: barIcon("BranchAlt"), onPress: () => sheet.set({ kind: "fork", id }) },
                  {
                    type: "submenu",
                    label: "Rewind",
                    icon: barIcon("EditPencil"),
                    items: back.length
                      ? back.map((each) => ({ type: "action" as const, label: each.title, onPress: () => sheet.set({ ...each.open, id }) }))
                      : [{ type: "action" as const, label: "No message to rewind to yet.", disabled: true, onPress: () => {} }],
                  },
                ],
              },
            ],
          },
        },
      ],
    });
  }, [id, rewinds, lost]);
}
