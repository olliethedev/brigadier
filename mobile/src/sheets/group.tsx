// The list inside a sheet: rows on Settings' card (the desktop palette) with no hairlines, a quiet 13 pt heading over it,
// grey 15 pt details; its capsule text field; the link-blue ‹ way back.
import { Children, type ComponentType, Fragment, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ChevronRight, type IconProps } from "../../../app/ui/src/icons";
import { color, radius, touch } from "../theme";

/** A row's grey desktop icon; a list row's grey ›. */
export const icon = (Icon: ComponentType<IconProps>, tint: string = color.mutedForeground) => <Icon width={17} height={17} color={tint} />;
export const chevron = <ChevronRight width={13} height={13} color={color.mutedForeground} />;

export const group = StyleSheet.create({
  // Settings' card (settings/parts.tsx), the desktop's SettingsCard [phone-polish D62 D65].
  card: { borderRadius: radius.settings, borderWidth: 1, borderColor: color.divider, backgroundColor: color.card, overflow: "hidden" },
  // The sheet's gap less, so the heading sits on its card.
  heading: { fontSize: 13, color: color.quietForeground, paddingHorizontal: 4, marginBottom: -10 },
  detail: { fontSize: 15, color: color.mutedForeground },
  empty: { fontSize: 15, color: color.mutedForeground, paddingVertical: 32, textAlign: "center" },
  field: { fontSize: 17, minHeight: touch, borderRadius: radius.capsule, borderWidth: 1, borderColor: color.divider, backgroundColor: color.fillFaint, paddingHorizontal: 16, paddingVertical: 10, color: color.foreground },
  back: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", minHeight: touch, gap: 4, flexShrink: 1 },
  backText: { fontSize: 17, color: color.link, flexShrink: 1 },
});

/** A card of rows with an inset hairline between each, iOS's own inset-grouped list: rounded 26, no border [D81 D85]. */
export function Card({ children }: { children: ReactNode }) {
  const rows = Children.toArray(children).filter(Boolean);
  return (
    <View style={list.card}>
      {rows.map((row, at) => (
        <Fragment key={at}>
          {at > 0 ? <View style={list.hair} /> : null}
          {row}
        </Fragment>
      ))}
    </View>
  );
}

/** One row: its icon in a fixed slot, its title over one grey line, what ends it (a value, ›, a switch, a check). */
export function ListRow({ icon, title, line, end, tone, label, disabled, onPress }: { icon?: ReactNode; title: string; line?: string; end?: ReactNode; tone?: string; label?: string; disabled?: boolean; onPress?: () => void }) {
  const body = (
    <>
      {icon !== undefined ? <View style={list.icon}>{icon}</View> : null}
      <View style={list.words}>
        <Text style={[list.title, tone !== undefined && { color: tone }]} numberOfLines={1}>{title}</Text>
        {line ? <Text style={[list.line, tone !== undefined && { color: tone }]} numberOfLines={1}>{line}</Text> : null}
      </View>
      {end}
    </>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" accessibilityLabel={label ?? title} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [list.row, pressed && { backgroundColor: color.fill }, disabled && { opacity: 0.4 }]}>{body}</Pressable>
  ) : (
    <View accessibilityLabel={label ?? title} style={list.row}>{body}</View>
  );
}

const list = StyleSheet.create({
  card: { borderRadius: 26, backgroundColor: color.card, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, paddingHorizontal: 16, paddingVertical: 10 },
  icon: { width: 24, alignItems: "center", justifyContent: "center" },
  words: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontSize: 17, color: color.foreground },
  line: { fontSize: 13, color: color.mutedForeground },
  // Under the words, clear of the icon's slot.
  hair: { marginLeft: 52, height: StyleSheet.hairlineWidth, backgroundColor: color.divider },
});
