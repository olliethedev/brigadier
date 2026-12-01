// iOS's inset-grouped list inside a sheet: rows on a rounded grey card with no hairlines, a grey 13 pt heading over it,
// grey 15 pt details; its rounded grey text field; the link-blue ‹ way back.
import { type SFSymbol, SymbolView } from "expo-symbols";
import { StyleSheet } from "react-native";
import { color, touch } from "../theme";

/** A row's grey SF Symbol; a list row's grey ›. */
export const icon = (name: SFSymbol, tint: string = color.mutedForeground) => <SymbolView name={name} size={17} tintColor={tint} />;
export const chevron = <SymbolView name="chevron.right" size={13} weight="semibold" tintColor={color.mutedForeground} />;

export const group = StyleSheet.create({
  card: { borderRadius: 12, backgroundColor: color.fill, overflow: "hidden" },
  // The sheet's gap less, so the heading sits on its card.
  heading: { fontSize: 13, color: color.mutedForeground, paddingHorizontal: 16, marginBottom: -10 },
  detail: { fontSize: 15, color: color.mutedForeground },
  empty: { fontSize: 15, color: color.mutedForeground, paddingVertical: 32, textAlign: "center" },
  field: { fontSize: 17, minHeight: touch, borderRadius: 10, backgroundColor: color.fill, paddingHorizontal: 12, paddingVertical: 10, color: color.foreground },
  back: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", minHeight: touch, gap: 4, flexShrink: 1 },
  backText: { fontSize: 17, color: color.link, flexShrink: 1 },
});
