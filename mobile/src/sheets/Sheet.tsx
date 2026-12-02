// A sheet over the thread: the desktop's dialog card (components/dialog.tsx, confirm-dialog.tsx) as iOS's own bottom
// sheet, laid out as Maps' and Find My's: its bold title and line from the left, ✕ level with the title, what it shows
// under them, its buttons full width at the end, the main one on top [phone-polish D29]. And a menu
// (components/menu.tsx) as a bottom sheet: the desktop's menu surface, its rows a finger tall. Both see-through over a
// blur, as the desktop's [D109].
import { BottomSheet, Group, Host, Mask, Rectangle, RNHostView, VStack } from "@expo/ui/swift-ui";
import { foregroundStyle, frame, presentationBackground, presentationDetents, presentationDragIndicator } from "@expo/ui/swift-ui/modifiers";
import { BlurView } from "expo-blur";
import { createContext, type ReactNode, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { X } from "../../../app/ui/src/icons";
import { color, opacity, radius, space, spacing, text, touch } from "../theme";

/**
 * iOS's own sheet (SwiftUI's, glass on iOS 26): a grabber, half or full height, dragged down to close. Closing waits
 * for its slide down before `onClose`, so what opens next isn't run over. `fit`: as tall as what it holds. `open`
 * false slides it down. An owner that keeps it (a confirm busy signing ignores onClose) gets it shown again.
 */
export function Native({ open = true, onClose, fit, fade, fill, rest, children }: { open?: boolean; onClose: () => void; fit?: boolean; fade?: boolean; /** The desktop palette's solid fill, not glass [phone-polish D65]; none: iOS's glass [D103]. */ fill?: string; /** Its lower height, what it holds measured, instead of half [D85]. */ rest?: number; children: ReactNode }) {
  const [shown, setShown] = useState(open);
  const [detent, setDetent] = useState<"medium" | "large">("medium");
  const low = rest ? { height: rest } : "medium";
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
        <Group modifiers={[...(fit ? [] : [presentationDetents([low, "large"], { selection: detent === "large" ? "large" : low, onSelectionChange: (to) => setDetent(to === "large" ? "large" : "medium") })]), presentationDragIndicator("visible"), ...(fill ? [presentationBackground(fill)] : [])]}>
          {fade ? (
            // What scrolls fades out at the sheet's top and foot, on its glass [phone-polish D31].
            <Mask>
              <RNHostView matchContents={fit ? { vertical: true } : false}>
                <View style={fit ? undefined : { flex: 1 }}>{children}</View>
              </RNHostView>
              <Mask.Content>
                <VStack spacing={0}>
                  <Edge down={false} />
                  <Rectangle modifiers={[foregroundStyle(color.foreground)]} />
                  <Edge down />
                </VStack>
              </Mask.Content>
            </Mask>
          ) : (
            <RNHostView matchContents={fit ? { vertical: true } : false}>
              <View style={fit ? undefined : { flex: 1 }}>{children}</View>
            </RNHostView>
          )}
        </Group>
      </BottomSheet>
    </Host>
  );
}

/** One edge of a sheet's fade, as a mask: clear at the sheet's edge to whole 24 in. Only its alpha counts. */
const Edge = ({ down }: { down: boolean }) => (
  <Rectangle modifiers={[frame({ height: 24 }), foregroundStyle({ type: "linearGradient", colors: down ? [color.foreground, "clear"] : ["clear", color.foreground], startPoint: { x: 0, y: 0 }, endPoint: { x: 0, y: 1 } })]} />
);

/**
 * `fit`: a confirm, as tall as what it holds and closed by its own Cancel (or a drag), so no ✕. `footer`'s buttons are
 * given Cancel first, as the desktop's; they show full width, the last (its action) on top.
 */
export function Sheet({ title, description, footer, fit, shut, onClose, children }: { title: string; description?: ReactNode; /** The dialog's footer: Cancel and its action. */ footer?: ReactNode; fit?: boolean; /** Slides it down, as ✕ does: `onClose` once it has gone. */ shut?: boolean; onClose: () => void; children?: ReactNode }) {
  const { width } = useWindowDimensions();
  // ✕ slides it down as a drag does; it's gone (or kept, and shown again) once iOS says so.
  const [open, setOpen] = useState(true);
  // A page of a flow draws in the flow's sheet, which closes as this page says.
  const flow = useContext(Flow);
  const inFlow = fit ? null : flow;
  useLayoutEffect(() => {
    if (inFlow) inFlow.page.current = onClose;
  });
  useEffect(() => {
    if (inFlow && shut) inFlow.shut();
  }, [inFlow, shut]);
  const body = (
    <>
      <View style={[st.header, !fit && st.headerBesideClose]}>
        <Text accessibilityRole="header" style={st.title}>{title}</Text>
        {description ? <Text style={st.description}>{description}</Text> : null}
      </View>
      {children}
      {footer ? <View style={st.footer}>{footer}</View> : null}
    </>
  );
  const page = (
    <>
      {fit ? (
        <SafeAreaView edges={["bottom"]} style={[st.card, { width }]}>{body}</SafeAreaView>
      ) : (
        <ScrollView style={st.page} contentContainerStyle={st.card} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>{body}</ScrollView>
      )}
      {fit ? null : (
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={() => (inFlow ? inFlow.shut() : setOpen(false))} style={({ pressed }) => [st.close, { opacity: pressed ? opacity.dialogClose : 1 }]}>
          <X width={15} height={15} color={color.mutedForeground} />
        </Pressable>
      )}
    </>
  );
  if (inFlow) return page;
  return (
    <Native open={open && !shut} fit={fit} fade={!fit} fill={color.background} onClose={() => (setOpen(true), onClose())}>
      {page}
    </Native>
  );
}

/** The flow a page's Sheet is in: the page in front's close, and the slide down. */
const Flow = createContext<{ page: { current: () => void }; shut: () => void } | null>(null);

/**
 * One sheet for pages moved between (a list and what it opens): each page's own Sheet draws inside it, so a move
 * neither drops the sheet nor brings a new one up at half height [D86 D114]. ✕ or a drag closes as the page in front
 * says; a page that goes back to the list there has the sheet come up again with it, as before.
 */
export function SheetFlow({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(true);
  const page = useRef<() => void>(() => {});
  const flow = useMemo(() => ({ page, shut: () => setOpen(false) }), []);
  return (
    <Native open={open} fade fill={color.background} onClose={() => (setOpen(true), page.current())}>
      <Flow.Provider value={flow}>{children}</Flow.Provider>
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
    <Native fit fade fill={color.popover} open={visible} onClose={() => (setGone(true), visible ? onClose() : onDismiss?.())}>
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
  card: { paddingHorizontal: 20, paddingTop: 28, paddingBottom: 20, gap: 20 },
  header: { gap: 8 },
  // Clear of the ✕, level with the title's first line.
  headerBesideClose: { paddingEnd: 44 },
  title: { fontSize: 22, lineHeight: 28, fontWeight: "700", color: color.foreground },
  description: { fontSize: 17, lineHeight: 22, color: color.mutedForeground },
  // Full width, Cancel (given first) under the action.
  footer: { flexDirection: "column-reverse", alignItems: "stretch", gap: space(2), paddingTop: space(1) },
  close: { position: "absolute", top: 24, end: 16, width: 36, height: 36, borderRadius: 18, backgroundColor: color.fill, alignItems: "center", justifyContent: "center" },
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
