// The drawer's computer rows, all one height [D126 D134 V2]: art, name, live line and ⋯; the picked one ringed. ⋯ or a
// touch and hold offers Try again and Forget. The front computer's Usage and Keep awake are tiles in a strip under them.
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

/** How it stands: a live dot and its line (Connected · Wi-Fi, Offline · last online 2h ago). */
export function RouteLine({ dot, line }: { dot: string; line: string }) {
  return (
    <View style={c.standing}>
      <View style={[c.dot, { backgroundColor: dot }]} />
      <Text style={c.line} numberOfLines={1}>{line}</Text>
    </View>
  );
}

/** A computer's row: a tap picks it (or tries it again). All computers has no `onForget`, so no menu. */
export function ComputerCard({ name, kind, line, dot, width, lit, again, onPress, onConnect, onForget }: { name: string; kind?: Kind; line: string; dot: string; width: number; lit: boolean; again: boolean; onPress: () => void; onConnect?: () => void; onForget?: () => void }) {
  const actions = onForget ? (
    <>
      {again && onConnect ? <UIButton onPress={onConnect}><DeskLabel title="Try again" icon="Reload" /></UIButton> : null}
      <UIButton role="destructive" onPress={onForget}><DeskLabel title="Forget this computer" icon="Trash" /></UIButton>
    </>
  ) : null;
  // ⋯ beside the row's tap, not in it, so opening the menu doesn't also pick or try again.
  const card = (
    // `width` fixed: the touch-and-hold menu's native host would size the row to its text.
    <View style={[c.card, { width }, lit && c.lit, again && !lit && c.off]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: lit }}
        accessibilityLabel={`${name}, ${line}`}
        accessibilityHint={again ? "Try again" : undefined}
        accessibilityActions={onForget ? [{ name: "forget", label: "Forget this computer" }] : undefined}
        onAccessibilityAction={onForget}
        onPress={onPress}
        style={({ pressed }) => [c.row, pressed && c.pressed]}
      >
        <ComputerArt name={name} kind={kind} size={44} />
        <View style={c.words}>
          {/* One line, so every row is one height [D134]: shrinks a little, then shortens. */}
          <Text style={c.name} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{name}</Text>
          <RouteLine dot={dot} line={line} />
        </View>
      </Pressable>
      {actions ? (
        <View style={c.more}>
          <Host matchContents>
            <Menu label={<UIImage systemName="ellipsis" size={15} color={color.mutedForeground} />}>{actions}</Menu>
          </Host>
        </View>
      ) : null}
    </View>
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

/** A tile in the strip: its icon and name, what it stands at (with `toggle` beside it), a bar for a share, and a line. */
export function Tile({ icon, label, value, line, tint, share, toggle, onPress }: { icon: ReactNode; label: string; value: string; line?: string; tint?: string; share?: number; toggle?: ReactNode; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={[label, value, line].filter(Boolean).join(", ")} onPress={onPress} style={({ pressed }) => [c.tile, pressed && c.pressed]}>
      <View style={c.tileHead}>{icon}<Text style={c.tileLabel} numberOfLines={1}>{label}</Text></View>
      <View style={c.tileHead}>
        <Text style={[c.tileValue, tint ? { color: tint } : null]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
        {toggle}
      </View>
      {share !== undefined ? <View style={c.bar}><View style={[c.barFill, { width: `${Math.min(100, share)}%` }, tint ? { backgroundColor: tint } : null]} /></View> : null}
      {line ? <Text style={c.tileLine} numberOfLines={2}>{line}</Text> : null}
    </Pressable>
  );
}

const c = StyleSheet.create({
  card: { minHeight: 76, flexDirection: "row", alignItems: "center", borderRadius: 22, backgroundColor: color.fillSubtle, borderWidth: 1.5, borderColor: "transparent" },
  lit: { borderColor: color.mutedForeground },
  pressed: { opacity: 0.6 },
  off: { opacity: 0.55 },
  row: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, paddingLeft: 14, paddingRight: 4 },
  words: { flex: 1, gap: 3 },
  more: { width: 36, height: 44, marginRight: 6, alignItems: "center", justifyContent: "center" },
  name: { fontSize: 17, fontWeight: "600", color: color.foreground },
  standing: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  line: { flexShrink: 1, fontSize: 14, color: color.mutedForeground },
  tile: { flex: 1, borderRadius: 18, padding: 12, gap: 4, backgroundColor: color.fillSubtle },
  tileHead: { flexDirection: "row", alignItems: "center", gap: 6 },
  tileLabel: { flex: 1, fontSize: 13, color: color.mutedForeground },
  tileValue: { flex: 1, fontSize: 17, fontWeight: "600", color: color.foreground },
  tileLine: { fontSize: 12, color: color.mutedForeground },
  bar: { height: 4, borderRadius: 2, backgroundColor: color.fill, overflow: "hidden" },
  barFill: { height: 4, borderRadius: 2, backgroundColor: color.foreground },
});
