// The drawer behind the sessions list's computer button, as Claude's [phone-polish D30]: it slides in from the left and
// pushes the page right. It picks what the list shows (All, or one computer) and stays open as it does, shut by the
// list's Sidebar button, a swipe or a tap on the page [D126 D134]. It is the connections list too: rows of one height,
// All computers one of them, each with its live dot and route, ⋯ or a hold for Try again or Forget, the picked one ringed
// and the front computer's grown by its Usage and Keep awake; Add a computer, the relay's use while on it, and a dock of
// Pull requests, Notes, Feedback and Settings [phone-polish D31 D38 D120 D135].
import { type ComponentType, type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Animated, LayoutAnimation, PanResponder, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { type IconProps, Plus, PullRequestOpen, Settings, StickyNote, ThumbMixed } from "../../../app/ui/src/icons";
import { Feedback, openFeedback } from "../feedback/Feedback";
import { ComputerCard, ROW_TEXT } from "./Computer";
import { Foot } from "./Foot";
import type { Mac } from "../../modules/link";
import { chatAsk, notesAsk, settingsAsk, showing } from "../lists/Sessions";
import { prPage } from "../prs/open";
import { namesOf, RelayUse, type Status, useStanding } from "../macs/Macs";
import { focus, macNow } from "../link";
import { color } from "../theme";

export type Paired = { macs: Mac[]; status: Record<string, Status> };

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
      // The page pushed aside takes every touch: a still one shuts it as a swipe does (a Pressable there kept the swipe).
      onStartShouldSetPanResponder: () => !opening,
      onPanResponderTerminationRequest: () => opening,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy) && (opening ? g.dx > 0 : g.dx < 0),
      onPanResponderMove: (_, g) => at.setValue(Math.max(0, Math.min(1, (opening ? 0 : 1) + g.dx / now.current.w))),
      onPanResponderRelease: (_, g) => {
        const { open, w, onOpen, onClose } = now.current;
        if (!opening && Math.abs(g.dx) < 8 && Math.abs(g.dy) < 8) return (settle(false), onClose());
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
  // On the tap's frame. The grown line moves to the new front row in one native step; picking All only moves the ring.
  const pick = (key: string) => {
    if (key !== "all" && key !== macNow()) LayoutAnimation.configureNext(LayoutAnimation.create(200, "easeInEaseOut", "opacity"));
    if (key !== "all") focus(key);
    showing.set(key);
  };
  const connected = paired.macs.filter((mac) => paired.status[mac.pk] === "connected").length;
  // A page from the drawer pushes over it, still open, and back shows it again as it was [D136].
  const away = (go: () => void) => (pc !== "all" && focus(pc), go());
  // Pairing's Start a chat opens a chat on the page: the drawer left open under the sheet shuts [D112].
  const chat = useSyncExternalStore(chatAsk.subscribe, chatAsk.get);
  useEffect(() => void (chat && onClose()), [chat]);
  // The grown row's computer: the one in front, which its Usage and Keep awake read and change.
  const front = paired.macs.find((mac) => mac.pk === macNow() && paired.status[mac.pk] === "connected");
  return (
    <View style={st.root}>
      <Animated.View pointerEvents={open ? "auto" : "none"} style={[st.panel, { width: w, opacity: at, transform: [{ translateX: at.interpolate({ inputRange: [0, 1], outputRange: [-w * 0.3, 0] }) }] }]}>
        <SafeAreaView edges={["top", "bottom"]} style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={st.list}>
            <Text accessibilityRole="header" style={st.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>Computers</Text>
            <View style={st.rows}>
              <ComputerCard name="All computers" kind="all" line={`${connected} of ${paired.macs.length} connected`} dot={connected ? color.success : color.faintForeground} width={w - 28} lit={pc === "all"} again={false} onPress={() => pick("all")} />
              {paired.macs.map((mac) => {
                const s = paired.status[mac.pk] ?? "cancelled";
                // Connected, a tap shows only its sessions; not, a tap tries again; while it connects, nothing.
                const again = s !== "connected" && s !== "connecting";
                const lit = pc === mac.pk;
                return (
                  <ComputerCard
                    key={mac.pk}
                    name={names[mac.pk]!}
                    line={line(s, mac)}
                    dot={s === "connected" ? color.success : s === "connecting" ? color.warning : color.faintForeground}
                    width={w - 28}
                    lit={lit}
                    again={again}
                    onPress={() => (s === "connected" ? pick(mac.pk) : again ? onConnect(mac) : undefined)}
                    onConnect={() => onConnect(mac)}
                    onForget={() => onForget(mac)}
                    grown={mac.pk === front?.pk ? <Foot pk={mac.pk} open={open} away={away} /> : undefined}
                  />
                );
              })}
            </View>
            {/* The sheet opens over the drawer, which is still there once it shuts [D60]. */}
            <Pressable accessibilityRole="button" onPress={onAdd} style={({ pressed }) => [st.add, pressed && st.addOn]}>
              <Plus width={20} height={20} color={color.link} />
              <Text style={st.addText} maxFontSizeMultiplier={ROW_TEXT}>Add a computer</Text>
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
        {open ? <View accessible accessibilityRole="button" accessibilityLabel="Close" onAccessibilityTap={onClose} style={StyleSheet.absoluteFill} {...toShut.panHandlers} /> : null}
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
  title: { fontSize: 34, fontWeight: "700", color: color.foreground, paddingLeft: 6, paddingBottom: 4 },
  rows: { gap: 8 },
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
