// The drawer behind the sessions list's computer button, as Claude's [phone-polish D30]: it slides in from the left and
// pushes the page right. It picks what the list shows (All, or one computer), and is the connections list too: each
// computer's live dot and how it stands, a hold for Try again or Forget, Add a computer, the relay's use while on it,
// and Settings at its foot [phone-polish D31].
import { type ComponentType, type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Animated, PanResponder, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button as UIButton, ContextMenu, Host, RNHostView } from "@expo/ui/swift-ui";
import { SymbolView } from "expo-symbols";
import { Check, Desktop, type IconProps, Plus, PullRequestOpen, Settings, StickyNote } from "../../../app/ui/src/icons";
import { Foot } from "./Foot";
import type { Mac } from "../../modules/link";
import { notesAsk, settingsAsk, showing } from "../lists/Sessions";
import { prPage } from "../prs/open";
import { REACH_WORDS } from "../../../app/shared/away";
import { namesOf, RelayUse, type Status, useStanding } from "../macs/Macs";
import { store } from "../../../app/shared/store";
import { focus } from "../link";
import { color } from "../theme";
import { DeskLabel } from "../desk";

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
  const pick = (key: string) => (key !== "all" && focus(key), showing.set(key), onClose());
  const away = (go: () => void) => (pc !== "all" && focus(pc), reopen.set(true), onClose(), go());
  return (
    <View style={st.root}>
      <Animated.View pointerEvents={open ? "auto" : "none"} style={[st.panel, { width: w, opacity: at, transform: [{ translateX: at.interpolate({ inputRange: [0, 1], outputRange: [-w * 0.3, 0] }) }] }]}>
        <SafeAreaView edges={["top", "bottom"]} style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={st.list}>
            <Text accessibilityRole="header" style={st.title}>Your computers</Text>
            <Item icon={AllComputers} label="All computers" on={pc === "all"} onPress={() => pick("all")} />
            {paired.macs.map((mac) => {
              const s = paired.status[mac.pk] ?? "cancelled";
              // Connected, a tap shows only its sessions; not, a tap tries again; while it connects, nothing.
              const again = s !== "connected" && s !== "connecting";
              const forget = "Forget this computer";
              return (
                <Host key={mac.pk} matchContents={{ vertical: true }}>
                  <ContextMenu>
                    <ContextMenu.Items>
                      {again ? <UIButton onPress={() => onConnect(mac)}><DeskLabel title="Try again" icon="Reload" /></UIButton> : null}
                      <UIButton role="destructive" onPress={() => onForget(mac)}><DeskLabel title={forget} icon="Trash" /></UIButton>
                    </ContextMenu.Items>
                    <ContextMenu.Trigger>
                      <RNHostView matchContents={{ vertical: true }}>
                        <Item icon={Desktop} dot={s === "connected" ? color.success : s === "connecting" ? color.warning : color.faintForeground} label={names[mac.pk]!} line={line(s, mac)} on={pc === mac.pk} action={again ? "Try again" : undefined} forget={() => onForget(mac)} onPress={() => (s === "connected" ? pick(mac.pk) : again ? onConnect(mac) : undefined)} />
                      </RNHostView>
                    </ContextMenu.Trigger>
                  </ContextMenu>
                </Host>
              );
            })}
            <Item icon={Plus} label="Add a computer" tint={color.link} onPress={() => away(onAdd)} />
            <Text style={st.hint}>{`Touch and hold a computer to forget it. ${REACH_WORDS.changeOn(false)}`}</Text>
            <Item icon={PullRequestOpen} label="Pull requests" onPress={() => away(() => prPage.set(true))} />
            <Item icon={StickyNote} label="Notes" onPress={() => away(() => notesAsk.set(true))} />
            <RelayUse macs={paired.macs} status={paired.status} />
          </ScrollView>
          <View style={st.foot}>
            {/* The desktop's sidebar foot [phone-polish D38], live as its rows are [D53]. */}
            <Foot open={open} Item={Item} away={away} />
            <Item icon={Settings} label="Settings" onPress={() => away(() => settingsAsk.set({}))} />
          </View>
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

// The desktop has one computer, so no icon for all of them: iOS's stack stays.
const AllComputers = ({ color: tint }: IconProps) => <SymbolView name="square.stack" size={20} tintColor={tint} />;

/** One of the drawer's rows: a desktop icon (a computer's with its state's dot), the words, a check on the picked one. */
function Item({ icon: Icon, dot, label, line, on, action, forget, tint = color.foreground, iconTint, onPress }: { icon: ComponentType<IconProps>; dot?: string; label: string; line?: string; on?: boolean; action?: string; forget?: () => void; tint?: string; iconTint?: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={[label, line].filter(Boolean).join(", ")} accessibilityHint={action} accessibilityActions={forget ? [{ name: "forget", label: "Forget this computer" }] : undefined} onAccessibilityAction={forget} onPress={onPress} style={({ pressed }) => [st.item, (pressed || on) && st.itemOn]}>
      <View style={st.icon}>
        <Icon width={20} height={20} color={iconTint ?? tint} />
        {dot ? <View style={[st.dot, { backgroundColor: dot }]} /> : null}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[st.label, { color: tint }]} numberOfLines={1}>{label}</Text>
        {line ? <Text style={st.line} numberOfLines={1}>{line}</Text> : null}
      </View>
      {action ? <Text style={st.action}>{action}</Text> : null}
      {on ? <Check width={15} height={15} color={color.foreground} /> : null}
    </Pressable>
  );
}

const st = StyleSheet.create({
  // The desktop's window around its sidebar: the drawer a layer of its own behind the page [D60].
  root: { flex: 1, backgroundColor: color.card },
  panel: { position: "absolute", top: 0, bottom: 0, left: 0 },
  list: { paddingHorizontal: 12, paddingTop: 12, gap: 2 },
  title: { fontSize: 28, fontWeight: "700", color: color.foreground, paddingHorizontal: 12, paddingBottom: 12 },
  foot: { paddingHorizontal: 12, paddingBottom: 8, gap: 2 },
  item: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, paddingHorizontal: 12, borderRadius: 14 },
  itemOn: { backgroundColor: color.fill },
  icon: { width: 28, alignItems: "center", justifyContent: "center" },
  dot: { position: "absolute", right: -2, top: -2, width: 8, height: 8, borderRadius: 4 },
  label: { fontSize: 17 },
  line: { fontSize: 13, color: color.mutedForeground },
  action: { fontSize: 15, color: color.link },
  hint: { fontSize: 13, color: color.mutedForeground, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 16 },
  page: { flex: 1, overflow: "hidden", backgroundColor: color.background },
  edge: { position: "absolute", left: 0, top: 0, bottom: 0, width: 14 },
  // Pushed aside, the page shows its rounded edge as Claude's does.
  pageOpen: { borderRadius: 40, borderWidth: StyleSheet.hairlineWidth, borderColor: color.border },
});
