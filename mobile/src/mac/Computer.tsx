// The drawer's computer cards, two to a row [D126 D132 V3]: art, name and route line; the picked one lit white, the one in
// front with its Usage and Keep awake chips. ⋯ or a touch and hold offers Try again and Forget. Each part is its own
// piece so another layout (V1 rows, V2 strip) only rearranges them.
import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Button as UIButton, ContextMenu, Host, Image as UIImage, Menu, RNHostView } from "../menu";
import Svg, { Path, Rect } from "react-native-svg";
import { DeskLabel } from "../desk";
import { color } from "../theme";

type Kind = "laptop" | "box" | "desktop" | "all";
/** The computer's shape, from its name: a laptop, a Mac mini, or a desktop. */
// shortcut: guessed from the name (the pairing has no model); upgrade when the Mac's hello says its model.
const kindOf = (name: string): Kind => (/macbook|laptop/i.test(name) ? "laptop" : /mini|studio/i.test(name) ? "box" : "desktop");

/** The computer as line-art, the pairing art's stroke; `size` its width. All computers is screens stacked, back to front. */
export function ComputerArt({ name, size, kind = kindOf(name), tint = color.foreground }: { name: string; size: number; kind?: Kind; tint?: string }) {
  return (
    <Svg width={size} height={(size * 60) / 100} viewBox="0 0 100 60" fill="none" stroke={tint} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
      {kind === "laptop" && <><Rect x={14} y={4} width={72} height={46} rx={6} /><Path d="M2 55h96M10 55l3 4h74l3-4" /></>}
      {kind === "box" && <><Rect x={6} y={22} width={88} height={26} rx={8} /><Path d="M20 54h60" /><Path d="M80 35h.01" strokeWidth={4} stroke={color.success} /></>}
      {kind === "desktop" && <><Rect x={10} y={2} width={80} height={46} rx={5} /><Path d="M10 40h80M44 48l-3 9M56 48l3 9M36 57h28" /></>}
      {kind === "all" && <><Path d="M32 10V7a5 5 0 0 1 5-5h54a5 5 0 0 1 5 5v34a5 5 0 0 1-5 5h-5" opacity={0.45} /><Path d="M20 18v-3a5 5 0 0 1 5-5h54a5 5 0 0 1 5 5v34a5 5 0 0 1-5 5h-3" opacity={0.7} /><Rect x={4} y={18} width={68} height={40} rx={6} /></>}
    </Svg>
  );
}

/** How it stands: a live dot and a short line (Wi-Fi, Relay, Offline · 2h ago). */
export function RouteLine({ dot, line, lit }: { dot: string; line: string; lit?: boolean }) {
  return (
    <View style={c.standing}>
      <View style={[c.dot, { backgroundColor: dot }]} />
      <Text style={[c.line, lit && c.litLine]} numberOfLines={1}>{line}</Text>
    </View>
  );
}

/** A computer's card: a tap picks it (or tries it again); `chips` its Usage and Keep awake. All computers has no `onForget`, so no menu. */
export function ComputerCard({ name, kind, line, label = line, dot, width, lit, again, onPress, onConnect, onForget, chips }: { name: string; kind?: Kind; line: string; label?: string; dot: string; width: number; lit: boolean; again: boolean; onPress: () => void; onConnect?: () => void; onForget?: () => void; chips?: ReactNode }) {
  const tint = lit ? color.primaryFg : color.foreground;
  const actions = onForget ? (
    <>
      {again && onConnect ? <UIButton onPress={onConnect}><DeskLabel title="Try again" icon="Reload" /></UIButton> : null}
      <UIButton role="destructive" onPress={onForget}><DeskLabel title="Forget this computer" icon="Trash" /></UIButton>
    </>
  ) : null;
  const route = <RouteLine dot={dot} line={line} lit={lit} />;
  const card = (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: lit }}
      accessibilityLabel={`${name}, ${label}`}
      accessibilityHint={again ? "Try again" : undefined}
      accessibilityActions={onForget ? [{ name: "forget", label: "Forget this computer" }] : undefined}
      onAccessibilityAction={onForget}
      onPress={onPress}
      style={({ pressed }) => [c.card, { width }, lit && c.lit, pressed && !lit && c.pressed, again && !lit && c.off]}
    >
      <View style={c.top}><ComputerArt name={name} kind={kind} size={42} tint={tint} />{chips ? route : null}</View>
      {/* Wraps to two lines at large text sizes, then shortens. */}
      <Text style={[c.name, lit && { color: tint }]} numberOfLines={2}>{name}</Text>
      {chips ?? route}
      {actions ? (
        <Host matchContents style={c.more}>
          <Menu label={<UIImage systemName="ellipsis" size={14} color={lit ? color.primaryFg : color.faintForeground} />}>{actions}</Menu>
        </Host>
      ) : null}
    </Pressable>
  );
  if (!actions) return card;
  return (
    <Host matchContents={{ vertical: true }} style={{ width }}>
      <ContextMenu>
        <ContextMenu.Items>{actions}</ContextMenu.Items>
        <ContextMenu.Trigger>
          <RNHostView matchContents={{ vertical: true }}>{card}</RNHostView>
        </ContextMenu.Trigger>
      </ContextMenu>
    </Host>
  );
}

/** A small control on the lit card: an icon and what it stands at; the whole chip a tap. */
export function Chip({ icon, label, value, tint, lit, onPress }: { icon: ReactNode; label: string; value: string; tint?: string; lit: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}, ${value}`} hitSlop={{ top: 8, bottom: 8 }} onPress={onPress} style={({ pressed }) => [c.chip, lit ? c.chipLit : c.chipDark, pressed && { opacity: 0.6 }]}>
      {icon}
      <Text style={[c.chipText, { color: tint ?? (lit ? color.primaryFg : color.foreground) }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{value}</Text>
    </Pressable>
  );
}

const c = StyleSheet.create({
  card: { minHeight: 104, borderRadius: 20, paddingTop: 11, paddingHorizontal: 12, paddingBottom: 10, gap: 6, backgroundColor: color.fillSubtle },
  lit: { backgroundColor: color.primary },
  pressed: { backgroundColor: color.fillHover },
  off: { opacity: 0.55 },
  top: { flexDirection: "row", alignItems: "center", gap: 8, paddingRight: 26 },
  more: { position: "absolute", top: 4, right: 4, width: 32, height: 32 },
  name: { fontSize: 15, fontWeight: "600", color: color.foreground, marginTop: 2 },
  standing: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  line: { flexShrink: 1, fontSize: 12.5, color: color.mutedForeground },
  litLine: { color: color.primaryFg, opacity: 0.6 },
  chip: { flexGrow: 1, flexBasis: 56, minHeight: 28, flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10 },
  chipLit: { backgroundColor: color.foreground },
  chipDark: { backgroundColor: color.fill },
  chipText: { flexShrink: 1, fontSize: 13, fontWeight: "500" },
});
