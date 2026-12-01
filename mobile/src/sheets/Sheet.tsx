// A sheet over the thread: the desktop's dialog card (components/dialog.tsx, confirm-dialog.tsx) as a phone's bottom
// sheet: its title and line, what it shows scrolling under them, its buttons at the end, ✕ in the corner. And a menu
// (components/menu.tsx) as a bottom sheet: the desktop's menu surface, its rows a finger tall. Both see-through over a
// blur, as the desktop's [D109].
import { BottomSheet, Group, Host, RNHostView } from "@expo/ui/swift-ui";
import { presentationDetents, presentationDragIndicator } from "@expo/ui/swift-ui/modifiers";
import { BlurView } from "expo-blur";
import { SymbolView } from "expo-symbols";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { color, opacity, radius, space, spacing, text, touch } from "../theme";

/**
 * iOS's own sheet (SwiftUI's, glass on iOS 26): a grabber, half or full height, dragged down to close. Closing waits
 * for its slide down before `onClose`, so what opens next isn't run over. `fit`: as tall as what it holds. `open`
 * false slides it down. An owner that keeps it (a confirm busy signing ignores onClose) gets it shown again.
 */
function Native({ open = true, onClose, fit, children }: { open?: boolean; onClose: () => void; fit?: boolean; children: ReactNode }) {
  const [shown, setShown] = useState(open);
  const kept = useRef({ open, live: true });
  kept.current.open = open;
  useEffect(() => setShown(open), [open]);
  useEffect(() => () => void (kept.current.live = false), []);
  const dismissed = () => {
    onClose();
    // Still here a moment later: the owner refused to close.
    setTimeout(() => kept.current.live && kept.current.open && setShown(true), 300);
  };
  return (
    <Host style={st.host} pointerEvents="none">
      <BottomSheet isPresented={shown} onIsPresentedChange={setShown} onDismiss={dismissed} fitToContents={fit}>
        <Group modifiers={[...(fit ? [] : [presentationDetents(["medium", "large"])]), presentationDragIndicator("visible")]}>
          <RNHostView matchContents={fit ? { vertical: true } : false}>
            <View style={fit ? undefined : { flex: 1 }}>{children}</View>
          </RNHostView>
        </Group>
      </BottomSheet>
    </Host>
  );
}

export function Sheet({ title, description, footer, onClose, children }: { title: string; description?: ReactNode; /** The dialog's footer: Cancel and its action. */ footer?: ReactNode; onClose: () => void; children?: ReactNode }) {
  return (
    <Native onClose={onClose}>
      <ScrollView style={st.page} contentContainerStyle={st.card} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <View style={st.header}>
          <Text style={st.title}>{title}</Text>
          {description ? <Text style={st.description}>{description}</Text> : null}
        </View>
        {children}
        {footer ? <View style={st.footer}>{footer}</View> : null}
      </ScrollView>
      <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={({ pressed }) => [st.close, { opacity: pressed ? opacity.dialogClose : 1 }]}>
        <SymbolView name="xmark" size={15} weight="semibold" tintColor={color.mutedForeground} />
      </Pressable>
    </Native>
  );
}

/**
 * A menu from the bottom: iOS's sheet, as tall as its rows; dragged down or a row picked closes it.
 * `onDismiss`: it has gone (`visible` false), so a sheet may open in its place.
 */
export function MenuSheet({ visible = true, onClose, onDismiss, children }: { visible?: boolean; onClose: () => void; onDismiss?: () => void; children: ReactNode }) {
  const [gone, setGone] = useState(!visible);
  const { width, height } = useWindowDimensions();
  useEffect(() => {
    if (visible) setGone(false);
  }, [visible]);
  if (gone) return null;
  return (
    <Native fit open={visible} onClose={() => (setGone(true), visible ? onClose() : onDismiss?.())}>
      {/* Sized to its rows, the sheet gives no width: the screen's, so long rows wrap; past 0.8 of the screen they scroll. */}
      <SafeAreaView edges={["bottom"]} style={{ width }}>
        <ScrollView style={{ maxHeight: height * 0.8 }} contentContainerStyle={st.menuIn} bounces={false}>{children}</ScrollView>
      </SafeAreaView>
    </Native>
  );
}

// The last answer, so a surface opened later starts right; solid until iOS first answers.
let reduced: boolean | null = null;
/** Whether iOS's Reduce Transparency is on, kept as it changes. */
export function useReduceTransparency() {
  const [on, setOn] = useState(reduced ?? true);
  useEffect(() => {
    let live = true;
    const set = (now: boolean) => ((reduced = now), live && setOn(now));
    void AccessibilityInfo.isReduceTransparencyEnabled().then(set);
    const changed = AccessibilityInfo.addEventListener("reduceTransparencyChanged", set);
    return () => {
      live = false;
      changed.remove();
    };
  }, []);
  return on;
}

/**
 * The blur under a see-through surface, filling it; the surface's own fill is the tint (bg-material, bg-menu).
 * UIKit takes no radius (theme.css's --blur-material, --blur-popover): its thinnest dark material in full is the nearest.
 * With Reduce Transparency on, no blur: the popover both tints mix from, solid.
 */
export function Blur() {
  if (useReduceTransparency()) return <View style={[StyleSheet.absoluteFill, { backgroundColor: color.popover }]} />;
  return <BlurView intensity={100} tint="systemUltraThinMaterialDark" style={StyleSheet.absoluteFill} />;
}

/** A menu's row, the desktop's DropdownMenuItem with its MenuRow: a 16 icon in grey, its title, a hint at its end. */
export function MenuItem({ icon, title, hint, disabled, onPress }: { icon?: ReactNode; title: string; hint?: string; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="menuitem" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [st.item, pressed && { backgroundColor: color.fill }, disabled && { opacity: opacity.disabled }]}>
      {icon !== undefined ? <View style={st.icon}>{icon}</View> : null}
      <Text style={st.itemText} numberOfLines={1}>{title}</Text>
      {hint ? <Text style={st.hint} numberOfLines={1}>{hint}</Text> : null}
    </Pressable>
  );
}

/** The desktop's DropdownMenuLabel, `variant="heading"`: plain grey words over a group. */
export const MenuLabel = ({ children }: { children: string }) => <Text style={st.label}>{children}</Text>;
/** The desktop's DropdownMenuSeparator. */
export const MenuSeparator = () => <View style={st.separator} />;

/** One row of the desktop's card (panel/source/rows.tsx Line): an icon in a 20 wide slot, its words, what ends them; a finger tall. */
export function Line({ icon, end, onPress, label, children }: { icon?: ReactNode; end?: ReactNode; onPress?: () => void; label?: string; children: ReactNode }) {
  const row = (
    <>
      <View style={st.slot}>{icon}</View>
      <View style={{ flex: 1 }}>{children}</View>
      {end}
    </>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [st.line, pressed && { backgroundColor: color.summaryRowHover }]}>{row}</Pressable>
  ) : (
    <View accessibilityLabel={label} style={st.line}>{row}</View>
  );
}

export const st = StyleSheet.create({
  // The desktop's dialog-card from the bottom, as tall as it needs: rounded-sheet, shadow-material, bg-material over a blur.
  host: { position: "absolute", width: 0, height: 0 },
  page: { flex: 1 },
  card: { paddingHorizontal: 20, paddingTop: 24, paddingBottom: 32, gap: 16 },
  header: { gap: 6, paddingHorizontal: touch, alignItems: "center" },
  title: { fontSize: 17, fontWeight: "600", color: color.foreground, textAlign: "center" },
  description: { fontSize: 15, color: color.mutedForeground, textAlign: "center" },
  footer: { flexDirection: "row", justifyContent: "flex-end", gap: space(2) },
  close: { position: "absolute", top: 14, end: 14, width: 32, height: 32, borderRadius: 16, backgroundColor: color.fill, alignItems: "center", justifyContent: "center" },
  // What a dialog's parts show: a section's heading, its lines, a note, a red line, blue words that act.
  heading: { fontSize: 15, fontWeight: "600", color: color.foreground },
  body: { fontSize: 15, color: color.foreground },
  muted: { fontSize: 15, color: color.mutedForeground },
  note: { fontSize: 13, color: color.mutedForeground },
  error: { fontSize: 13, color: color.destructive },
  link: { fontSize: 15, color: color.link },
  backdrop: { backgroundColor: color.dialogBackdrop },
  menuIn: { paddingHorizontal: 12, paddingTop: 28, paddingBottom: 8 },
  item: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48, paddingHorizontal: 12, borderRadius: 12 },
  icon: { width: spacing.iconMd, alignItems: "center", justifyContent: "center" },
  itemText: { fontSize: 17, color: color.foreground, flex: 1 },
  hint: { fontSize: 13, color: color.mutedForeground, flexShrink: 1 },
  label: { fontSize: 13, color: color.mutedForeground, paddingVertical: 6, paddingHorizontal: 12 },
  line: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: touch, paddingHorizontal: 12, borderRadius: 12 },
  slot: { minWidth: space(5), alignItems: "center", justifyContent: "center" },
  lineText: { fontSize: 17, color: color.foreground },
  separator: { height: 1, marginHorizontal: space(1), marginVertical: space(1), backgroundColor: color.border },
});
