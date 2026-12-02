// The drawer's computer cards, drawn as the pairing stills are [D105 D120]: the picked one large, with its own Usage
// and Keep awake under it; the others a line each. ⋯ or a touch and hold offers Try again and Forget.
import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Button as UIButton, ContextMenu, Host, Image as UIImage, Menu, RNHostView } from "@expo/ui/swift-ui";
import Svg, { Path, Rect } from "react-native-svg";
import { DeskLabel } from "../desk";
import { color } from "../theme";

/** The computer's shape, from its name: a laptop, a Mac mini, or a desktop. */
// shortcut: guessed from the name (the pairing has no model); upgrade when the Mac's hello says its model.
const kindOf = (name: string) => (/macbook|laptop/i.test(name) ? "laptop" : /mini|studio/i.test(name) ? "box" : "desktop");

/** The computer as line-art, the pairing art's stroke; `size` its width. */
export function ComputerArt({ name, size }: { name: string; size: number }) {
  const kind = kindOf(name);
  return (
    <Svg width={size} height={(size * 60) / 100} viewBox="0 0 100 60" fill="none" stroke={color.foreground} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
      {kind === "laptop" && <><Rect x={14} y={4} width={72} height={46} rx={6} /><Path d="M2 55h96M10 55l3 4h74l3-4" /></>}
      {kind === "box" && <><Rect x={6} y={22} width={88} height={26} rx={8} /><Path d="M20 54h60" /><Path d="M80 35h.01" strokeWidth={4} stroke={color.success} /></>}
      {kind === "desktop" && <><Rect x={10} y={2} width={80} height={46} rx={5} /><Path d="M10 40h80M44 48l-3 9M56 48l3 9M36 57h28" /></>}
    </Svg>
  );
}

/** One computer: large when picked (`children` its tiles), else a line; a tap picks it or tries it again. */
export function ComputerCard({ name, line, dot, big, on, again, onPress, onConnect, onForget, children }: { name: string; line: string; dot: string; big: boolean; on: boolean; again: boolean; onPress: () => void; onConnect: () => void; onForget: () => void; children?: ReactNode }) {
  const actions = (
    <>
      {again ? <UIButton onPress={onConnect}><DeskLabel title="Try again" icon="Reload" /></UIButton> : null}
      <UIButton role="destructive" onPress={onForget}><DeskLabel title="Forget this computer" icon="Trash" /></UIButton>
    </>
  );
  const more = (
    <Host matchContents style={c.more}>
      <Menu label={<UIImage systemName="ellipsis" size={15} color={color.mutedForeground} />}>{actions}</Menu>
    </Host>
  );
  const words = (
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={big ? c.nameBig : c.name} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{name}</Text>
      <View style={c.standing}>
        <View style={[c.dot, { backgroundColor: dot }]} />
        <Text style={c.line} numberOfLines={1}>{line}</Text>
      </View>
    </View>
  );
  const card = (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={`${name}, ${line}`}
      accessibilityHint={again ? "Try again" : undefined}
      accessibilityActions={[{ name: "forget", label: "Forget this computer" }]}
      onAccessibilityAction={onForget}
      onPress={onPress}
      style={({ pressed }) => [c.card, on && c.on, pressed && c.pressed, again && !big && c.off]}
    >
      {big ? (
        <View style={{ gap: 14 }}>
          <View style={c.top}><ComputerArt name={name} size={84} />{more}</View>
          {words}
          {children}
        </View>
      ) : (
        <View style={c.row}><ComputerArt name={name} size={48} />{words}{more}</View>
      )}
    </Pressable>
  );
  return (
    <Host matchContents={{ vertical: true }}>
      <ContextMenu>
        <ContextMenu.Items>{actions}</ContextMenu.Items>
        <ContextMenu.Trigger>
          <RNHostView matchContents={{ vertical: true }}>{card}</RNHostView>
        </ContextMenu.Trigger>
      </ContextMenu>
    </Host>
  );
}

/** A tile in the picked card: its icon and name, what it stands at, a line, and a bar for a share. */
export function Tile({ icon, label, value, line, tint, share, onPress }: { icon: ReactNode; label: string; value: string; line?: string; tint?: string; share?: number; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={[label, value, line].filter(Boolean).join(", ")} onPress={onPress} style={({ pressed }) => [c.tile, pressed && c.pressed]}>
      <View style={c.tileHead}>{icon}<Text style={c.tileLabel} numberOfLines={1}>{label}</Text></View>
      <Text style={[c.tileValue, tint ? { color: tint } : null]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      {share !== undefined ? <View style={c.bar}><View style={[c.barFill, { width: `${Math.min(100, share)}%` }, tint ? { backgroundColor: tint } : null]} /></View> : null}
      {line ? <Text style={c.tileLine} numberOfLines={2}>{line}</Text> : null}
    </Pressable>
  );
}

const c = StyleSheet.create({
  card: { borderRadius: 26, padding: 16, backgroundColor: color.fillSubtle, borderWidth: 1.5, borderColor: "transparent" },
  on: { borderColor: color.mutedForeground, backgroundColor: color.fill },
  pressed: { backgroundColor: color.fillHover },
  off: { opacity: 0.6 },
  top: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between" },
  row: { flexDirection: "row", alignItems: "center", gap: 14 },
  more: { width: 36, height: 36 },
  name: { fontSize: 18, fontWeight: "600", color: color.foreground },
  nameBig: { fontSize: 22, fontWeight: "700", color: color.foreground },
  standing: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  line: { flex: 1, fontSize: 14, color: color.mutedForeground },
  tile: { flex: 1, borderRadius: 18, padding: 12, gap: 4, backgroundColor: color.fillSubtle },
  tileHead: { flexDirection: "row", alignItems: "center", gap: 6 },
  tileLabel: { flex: 1, fontSize: 13, color: color.mutedForeground },
  tileValue: { fontSize: 17, fontWeight: "600", color: color.foreground },
  tileLine: { fontSize: 12, color: color.mutedForeground },
  bar: { height: 4, borderRadius: 2, backgroundColor: color.fill, overflow: "hidden" },
  barFill: { height: 4, borderRadius: 2, backgroundColor: color.foreground },
});
