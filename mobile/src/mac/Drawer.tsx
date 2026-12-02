// The drawer behind the sessions list's computer button, as Claude's [phone-polish D30]: it slides in from the left and
// pushes the page right. It picks what the list shows (All, or one computer) and stays open as it does, shut by its
// toggle, a swipe or a tap on the page [D126]. It is the connections list too: small cards two to a row, All computers
// one of them, each with its live dot and route, ⋯ or a hold for Try again or Forget, the front one's Usage and Keep
// awake chips, Add a computer, the relay's use while on it, and a dock of Pull requests, Notes, Feedback and Settings
// [phone-polish D31 D38 D120 D132].
import { type ComponentType, type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Animated, PanResponder, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { type IconProps, Plus, PullRequestOpen, Settings, Sidebar, StickyNote, ThumbMixed } from "../../../app/ui/src/icons";
import { Feedback, openFeedback } from "../feedback/Feedback";
import { ComputerCard } from "./Computer";
import { Foot } from "./Foot";
import { Glass } from "../Glass";
import type { Mac } from "../../modules/link";
import { chatAsk, notesAsk, settingsAsk, showing } from "../lists/Sessions";
import { prPage } from "../prs/open";
import { namesOf, RelayUse, type Status, useStanding } from "../macs/Macs";
import { store } from "../../../app/shared/store";
import { focus, macNow } from "../link";
import { color, touch } from "../theme";
import { CONNECTION_WORDS } from "../../../app/shared/words";

export type Paired = { macs: Mac[]; status: Record<string, Status> };

/** A page opened from the drawer: back from it (button or swipe) lands in the drawer, open, not on the list [D60]. */
export const reopen = store(false);

export function Drawer({ open, edge, onOpen, onClose, paired, onConnect, onForget, onAdd, children }: { open: boolean; edge: boolean; onOpen: () => void; onClose: () => void; paired: Paired; onConnect: (mac: Mac) => void; onForget: (mac: Mac) => void; onAdd: () => void; children: ReactNode }) {
  const { width } = useWindowDimensions();
  const w = Math.min(width * 0.82, 340);
  const at = useRef(new Animated.Value(0)).current;
  const settle = (to: boolean) => Animated.spring(at, { toValue: to ? 1 : 0, useNativeDriver: true, bounciness: 0, speed: 16 }).start();
  useEffect(() => settle(open), [open]);
  // Dragged as iOS's own: from the list's left edge it follows the finger open; on the page pushed aside, back shut.
  // Made once, reading the props as they are now, so a render mid-drag doesn't swap the responder under the finger.
  const now = useRef({ open, w, onOpen, onClose });
  now.current = { open, w, onOpen, onClose };
  const drag = (opening: boolean) =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy) && (opening ? g.dx > 0 : g.dx < 0),
      onPanResponderMove: (_, g) => at.setValue(Math.max(0, Math.min(1, (opening ? 0 : 1) + g.dx / now.current.w))),
      onPanResponderRelease: (_, g) => {
        const { open, w, onOpen, onClose } = now.current;
        const to = opening ? g.dx > w / 3 || g.vx > 0.5 : !(g.dx < -w / 3 || g.vx < -0.5);
        settle(to);
        if (to !== open) (to ? onOpen : onClose)();
      },
      onPanResponderTerminate: () => settle(now.current.open),
    });
  const [fromEdge] = useState(() => drag(true));
  const [toShut] = useState(() => drag(false));
  const pc = useSyncExternalStore(showing.subscribe, showing.get);
  const line = useStanding();
  const names = namesOf(paired.macs);
  const pick = (key: string) => (key !== "all" && focus(key), showing.set(key));
  // Two to a row in the list's padding.
  const tile = (w - 28 - 8) / 2;
  const connected = paired.macs.filter((mac) => paired.status[mac.pk] === "connected").length;
  const away = (go: () => void) => (pc !== "all" && focus(pc), reopen.set(true), onClose(), go());
  // Pairing's Start a chat opens a chat on the page: the drawer left open under the sheet shuts [D112].
  const chat = useSyncExternalStore(chatAsk.subscribe, chatAsk.get);
  useEffect(() => void (chat && onClose()), [chat]);
  // The card with the chips: the computer in front, which its Usage and Keep awake read and change.
  const front = macNow();
  return (
    <View style={st.root}>
      <Animated.View pointerEvents={open ? "auto" : "none"} style={[st.panel, { width: w, opacity: at, transform: [{ translateX: at.interpolate({ inputRange: [0, 1], outputRange: [-w * 0.3, 0] }) }] }]}>
        <SafeAreaView edges={["top", "bottom"]} style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={st.list}>
            <View style={st.head}>
              <Text accessibilityRole="header" style={st.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>Computers</Text>
              {/* The desktop's sidebar toggle shuts it, as the desktop's shuts its sidebar [D44 D126]. */}
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose}>
                <Glass interactive style={st.close}><Sidebar width={20} height={20} color={color.foreground} /></Glass>
              </Pressable>
            </View>
            <View style={st.grid}>
              <ComputerCard name="All computers" kind="all" line={`${connected} of ${paired.macs.length} connected`} dot={connected ? color.success : color.faintForeground} width={tile} lit={pc === "all"} again={false} onPress={() => pick("all")} />
              {paired.macs.map((mac) => {
                const s = paired.status[mac.pk] ?? "cancelled";
                // Connected, a tap shows only its sessions; not, a tap tries again; while it connects, nothing.
                const again = s !== "connected" && s !== "connecting";
                const lit = pc === mac.pk;
                const full = line(s, mac);
                return (
                  <ComputerCard
                    key={mac.pk}
                    name={names[mac.pk]!}
                    // The card's short line: the route alone, and "2h ago" for "last online 2h ago".
                    line={full.replace(`${CONNECTION_WORDS.ready} · `, "").replace("last online ", "")}
                    label={full}
                    dot={s === "connected" ? color.success : s === "connecting" ? color.warning : color.faintForeground}
                    width={tile}
                    lit={lit}
                    again={again}
                    onPress={() => (s === "connected" ? pick(mac.pk) : again ? onConnect(mac) : undefined)}
                    onConnect={() => onConnect(mac)}
                    onForget={() => onForget(mac)}
                    chips={mac.pk === front && s === "connected" ? <Foot open={open} lit={lit} away={away} /> : undefined}
                  />
                );
              })}
            </View>
            {/* The sheet opens over the drawer, which is still there once it shuts [D60]. */}
            <Pressable accessibilityRole="button" onPress={onAdd} style={({ pressed }) => [st.add, pressed && st.addOn]}>
              <Plus width={20} height={20} color={color.link} />
              <Text style={st.addText}>Add a computer</Text>
            </Pressable>
            <RelayUse macs={paired.macs} status={paired.status} />
          </ScrollView>
          <View style={st.dock}>
            <Dock icon={PullRequestOpen} label="Pull requests" onPress={() => away(() => prPage.set(true))} />
            <Dock icon={StickyNote} label="Notes" onPress={() => away(() => notesAsk.set(true))} />
            <Dock icon={ThumbMixed} label="Feedback" onPress={() => away(openFeedback)} />
            <Dock icon={Settings} label="Settings" onPress={() => away(() => settingsAsk.set({}))} />
          </View>
          <Feedback />
        </SafeAreaView>
      </Animated.View>
      <Animated.View style={[st.page, open && st.pageOpen, { transform: [{ translateX: at.interpolate({ inputRange: [0, 1], outputRange: [0, w] }) }] }]}>
        {children}
        {/* The page pushed aside: a tap on it closes the drawer. */}
        {open ? <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={StyleSheet.absoluteFill} {...toShut.panHandlers} /> : null}
        {/* The list's left edge only: elsewhere that edge is the stack's swipe back. */}
        {!open && edge ? <View style={st.edge} {...fromEdge.panHandlers} /> : null}
      </Animated.View>
    </View>
  );
}

/** One of the dock's round buttons at the drawer's foot, its name under it. */
function Dock({ icon: Icon, label, onPress }: { icon: ComponentType<IconProps>; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={st.dockItem}>
      {({ pressed }) => (
        <>
          <View style={[st.dockRound, pressed && st.addOn]}><Icon width={22} height={22} color={color.foreground} /></View>
          <Text style={st.dockLabel} numberOfLines={1} adjustsFontSizeToFit>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

const st = StyleSheet.create({
  // The desktop's window around its sidebar: the drawer a layer of its own behind the page [D60].
  root: { flex: 1, backgroundColor: color.card },
  panel: { position: "absolute", top: 0, bottom: 0, left: 0 },
  list: { paddingHorizontal: 14, paddingTop: 12, paddingBottom: 16, gap: 10 },
  head: { flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 6, paddingBottom: 4 },
  title: { flex: 1, fontSize: 34, fontWeight: "700", color: color.foreground },
  // Glass over the flat panel shows nothing: the dock's soft fill under it makes the round.
  close: { width: touch, height: touch, borderRadius: touch / 2, alignItems: "center", justifyContent: "center", backgroundColor: color.fillSubtle },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  add: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48, paddingHorizontal: 18, borderRadius: 20, borderWidth: 1.5, borderStyle: "dashed", borderColor: color.border },
  addOn: { backgroundColor: color.fill },
  addText: { fontSize: 17, color: color.link },
  dock: { flexDirection: "row", justifyContent: "space-around", paddingHorizontal: 8, paddingTop: 8, paddingBottom: 4 },
  dockItem: { alignItems: "center", gap: 6, width: 76 },
  dockRound: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", backgroundColor: color.fillSubtle },
  dockLabel: { fontSize: 12, color: color.mutedForeground },
  page: { flex: 1, overflow: "hidden", backgroundColor: color.background },
  edge: { position: "absolute", left: 0, top: 0, bottom: 0, width: 14 },
  // Pushed aside, the page shows its rounded edge as Claude's does.
  pageOpen: { borderRadius: 40, borderWidth: StyleSheet.hairlineWidth, borderColor: color.border },
});
