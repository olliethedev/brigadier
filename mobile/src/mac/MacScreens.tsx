import { DarkTheme, NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator, type NativeStackNavigationOptions } from "@react-navigation/native-stack";
import { useLayoutEffect, useSyncExternalStore } from "react";
import { Text, useWindowDimensions, View } from "react-native";
import { statusWords } from "../../../app/shared/rows";
import { TERMINAL_WORDS } from "../../../app/shared/terminal";
import { CHAT_TAB_WORDS } from "../../../app/shared/words";
import { Archive, SidebarError } from "../../../app/ui/src/icons";
import { Spin } from "../compose/motion";
import { ProjectBadge, Sessions } from "../lists/Sessions";
import { Samples } from "../samples/Samples";
import { rewindsOf, sheet } from "../sheets/Sheets";
import { lostRewinds } from "../rewind/Rewind";
import { Start } from "../start/Start";
import { StateDot } from "../StateDot";
import { color, radius, space, text, touch } from "../theme";
import { Thread } from "../thread/Thread";
import { Glass } from "../Glass";
import { allMacs } from "../pair/pair";
import { focus, macNow } from "../link";
import { closeThread, computers, lists, openThread, thread } from "./mac";

export type Screens = { sessions: undefined; thread: { id: string; title: string }; samples: undefined; start: { project?: string; folder?: string; name: string } };
const Stack = createNativeStackNavigator<Screens>();

const theme = { ...DarkTheme, colors: { ...DarkTheme.colors, background: "#000", card: "#000", text: color.foreground, border: color.border, primary: color.primary } };

/** A signed-in Mac: its sessions, a session's thread, a new chat, and the samples screen. */
/** `open`: a screen to start on (simulator screenshots only). */
export function MacScreens({ name, onMacs, open }: { name: string; onMacs: () => void; open?: "thread" | "samples" | "start" }) {
  const ready = useSyncExternalStore(lists.subscribe, () => lists.get().ready);
  // The computer in front, which a session opened from All may have changed [phone-polish D25].
  const named = useSyncExternalStore(lists.subscribe, () => computers.get()[macNow()]?.name || name);
  return (
    <NavigationContainer theme={theme}>
      <Stack.Navigator initialRouteName={open ?? "sessions"} screenOptions={{ headerShadowVisible: false }}>
        <Stack.Screen
          name="sessions"
          options={{
            title: named,
            // iOS's large title over the list, its bar glass on iOS 26 (transparent, the list scrolling under it).
            headerLargeTitleEnabled: true,
            headerTransparent: true,
            headerLargeTitleShadowVisible: false,
            unstable_headerLeftItems: () => [{ type: "button", label: allMacs() ? "Your Macs" : "Your computers", icon: { type: "sfSymbol", name: "laptopcomputer" }, onPress: onMacs }],
          }}
        >
          {({ navigation }) => (
            <Sessions
              onOpen={(row) => {
                openThread(row.id, row.mac);
                navigation.navigate("thread", { id: row.id, title: row.title });
              }}
              onSamples={() => navigation.navigate("samples")}
              onNew={(project) => {
                focus(project.mac);
                navigation.navigate("start", { project: project.id, name: project.name });
              }}
            />
          )}
        </Stack.Screen>
        <Stack.Screen name="thread" component={Thread} initialParams={open === "thread" ? { id: "s1", title: "Fix the failing login test" } : undefined} options={({ route, navigation }) => ({ title: route.params?.title ?? "", headerTitle: () => (route.params?.id ? <ChatTitle id={route.params.id} title={route.params.title} setOptions={navigation.setOptions} /> : null) })} listeners={{ beforeRemove: closeThread }} />
        <Stack.Screen name="start" options={{ title: "New chat" }} initialParams={open === "start" ? { project: "p1", name: "brigadier" } : undefined}>
          {({ navigation, route }) => (
            <Start
              project={route.params.project}
              folder={route.params.folder}
              name={route.params.name}
              onStarted={(id, title) => {
                openThread(id);
                navigation.replace("thread", { id, title });
              }}
            />
          )}
        </Stack.Screen>
        <Stack.Screen name="samples" component={Samples} options={{ title: "Samples" }} />
      </Stack.Navigator>
    </NavigationContainer>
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
    <Glass style={{ maxWidth: width - 2 * (touch + space(6)), borderRadius: 999, paddingHorizontal: 16, paddingVertical: 5, alignItems: "center" }}>
      <Text accessibilityRole="header" accessibilityLabel={archived ? `${named} (Archived)` : [named, words].filter(Boolean).join(" · ")} style={{ fontSize: 15, fontWeight: "600", color: color.foreground }} numberOfLines={1}>
        {named}
      </Text>
      {under ? <Text style={{ fontSize: 12, color: color.mutedForeground }} numberOfLines={1}>{under}</Text> : null}
    </Glass>
  );
}

/** What the ⋯ menu's sheets are, in its order, each with its symbol. */
const SHEETS = [
  ["Changes", "plus.forwardslash.minus", "changes"],
  ["Files", "folder", "files"],
  ["Notes", "note.text", "notes"],
  [TERMINAL_WORDS.name, "terminal", "terminals"],
  ["Background", "clock", "background"],
  ["Site preview", "globe", "sites"],
  ["Plan", "checklist", "plan"],
  ["Pull requests", "arrow.triangle.pull", "prs"],
  ["Sources", "link", "sources"],
] as const;

/**
 * The thread's ⋯ as iOS's own menu, what the bottom one (Sheets.tsx SessionMenu) holds: the sheets, then Fork, and
 * Rewind's messages under it. It's set again whenever what Rewind lists changes.
 */
function useThreadMenu(id: string, setOptions: (options: NativeStackNavigationOptions) => void) {
  const key = () => JSON.stringify(rewindsOf(id).map((each) => each.title));
  const rewinds = useSyncExternalStore(thread.subscribe, key);
  const lost = useSyncExternalStore(lostRewinds.subscribe, key);
  useLayoutEffect(() => {
    const back = rewindsOf(id);
    setOptions({
      unstable_headerRightItems: () => [
        {
          type: "menu",
          label: CHAT_TAB_WORDS.actions,
          icon: { type: "sfSymbol", name: "ellipsis" },
          menu: {
            items: [
              ...SHEETS.map(([label, icon, kind]) => ({ type: "action" as const, label, icon: { type: "sfSymbol" as const, name: icon }, onPress: () => sheet.set({ kind, id }) })),
              {
                type: "submenu",
                label: "",
                inline: true,
                items: [
                  { type: "action", label: "Fork", icon: { type: "sfSymbol", name: "arrow.triangle.branch" }, onPress: () => sheet.set({ kind: "fork", id }) },
                  {
                    type: "submenu",
                    label: "Rewind",
                    icon: { type: "sfSymbol", name: "arrow.uturn.backward" },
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
