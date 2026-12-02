// The list inside a sheet: rows on Settings' card (the desktop palette) with no hairlines, a quiet 13 pt heading over it,
// grey 15 pt details; its capsule text field; the link-blue ‹ way back.
import type { ComponentType } from "react";
import { StyleSheet } from "react-native";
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
