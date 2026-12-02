// What the drawer's computer rows say, as the desktop's Settings › Connections does (settings/connections.tsx,
// connections-device.tsx): each one's name (two of one name numbered), how it stands, and the relay's use while on
// it. The page that listed them is gone: the drawer is where computers are managed [phone-polish D29, D39].
import { useSyncExternalStore } from "react";
import { StyleSheet, Text, View } from "react-native";
import { current, nearly, pausedLine, REACH_WORDS, used } from "../../../app/shared/away";
import { CONNECTION_WORDS, sentAt } from "../../../app/shared/words";
import type { Mac } from "../../modules/link";
import { macNow, way, ways } from "../link";
import { problems } from "../Notice";
import type { Problem } from "../pair/pair";
import { color } from "../theme";

/**
 * `seen`: the relay says the Mac is offline, and when it was last there (unix s, 0 if never). `paused`: the relay
 * carries none of its streams until then (0: no date).
 */
export type Status = "connecting" | "connected" | Problem | "cancelled" | { seen: number } | { paused: number };

const said = (s: Status, name: string) =>
  typeof s === "object" ? ("paused" in s ? pausedLine(s.paused, name) : s.seen ? `Offline · last online ${sentAt(s.seen * 1000)}` : "Offline")
  : s === "connected" ? CONNECTION_WORDS.ready : s === "connecting" ? CONNECTION_WORDS.connecting : s === "cancelled" ? "Not connected" : problems()[s].title;

/**
 * Each computer's name as the phone shows it: two of one name (two Macs called "MacBook Pro" is real life) get "2", "3"
 * after it in the order they were paired, the same in the drawer, the title and here [phone-polish D29].
 */
export function namesOf(list: { pk: string; name: string }[]): Record<string, string> {
  const seen: Record<string, number> = {};
  const total = (name: string) => list.filter((each) => each.name === name).length;
  return Object.fromEntries(list.map((each) => [each.pk, total(each.name) > 1 ? `${each.name} ${(seen[each.name] = (seen[each.name] ?? 0) + 1)}` : each.name]));
}

/** How a paired computer stands, in one line: Connected · Wi-Fi, Connecting…, Offline · last online …, or what went wrong. */
export function useStanding() {
  const routes = useSyncExternalStore(ways.subscribe, ways.get);
  return (s: Status, mac: Mac) => (s === "connected" && routes[mac.pk]?.via ? `${CONNECTION_WORDS.ready} · ${REACH_WORDS.routeNames[routes[mac.pk].via!]}` : said(s, mac.name));
}

/** The relay use of the computer in front, only while it is on the relay; changed only on the computer [D11, D18]. */
export function RelayUse({ macs, status }: { macs: Mac[]; status: Record<string, Status> }) {
  const { via, usage: last } = useSyncExternalStore(way.subscribe, way.get);
  const on = macs.find((mac) => mac.pk === macNow() && status[mac.pk] === "connected");
  const usage = on && via === "relay" && last ? current(last) : null;
  const share = usage?.ceiling ? Math.min(100, (usage.used / usage.ceiling) * 100) : 0;
  if (!usage || !on) return null;
  return (
    <View style={st.section}>
      <Text accessibilityRole="header" style={st.sectionTitle}>{REACH_WORDS.relayUse}</Text>
      <View style={st.card}>
        <View style={[st.row, st.info]}>
          <Text style={[st.rowLine, st.grow, (usage.paused !== null || nearly(usage)) && st.warning]}>{usage.paused !== null ? pausedLine(usage.paused === "budget" ? 0 : usage.until, on.name) : used(usage)}</Text>
          {usage.ceiling > 0 && (
            <View accessibilityLabel="Used this month" accessibilityValue={{ min: 0, max: 100, now: Math.round(share) }} style={st.bar}>
              <View style={[st.fill, { width: `${share}%` }, (usage.paused !== null || share >= 80) && st.fillWarning]} />
            </View>
          )}
        </View>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  // iOS's inset-grouped list on black: a large title, the group rounded 12 and 16 in, rows at least 44 tall.
  page: { flex: 1, backgroundColor: color.background },
  column: { paddingHorizontal: 16, paddingBottom: 48, gap: 20 },
  title: { fontSize: 34, fontWeight: "700", color: color.foreground, paddingTop: 12, paddingHorizontal: 4 },
  card: { borderRadius: 12, backgroundColor: color.composer, overflow: "hidden" },
  hair: { marginLeft: 60, height: StyleSheet.hairlineWidth, backgroundColor: color.divider },
  // The row's laptop in a 32 slot, its state's dot on its corner.
  icon: { width: 32, alignItems: "center", justifyContent: "center" },
  dot: { position: "absolute", right: 0, top: 0, width: 8, height: 8, borderRadius: 4 },
  action: { fontSize: 17, color: color.link, paddingRight: 8 },
  row: { flexDirection: "row", alignItems: "center" },
  rowPress: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 60, paddingLeft: 12, paddingRight: 12, paddingVertical: 10 },
  pressed: { backgroundColor: color.fill },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 17, color: color.foreground },
  rowLine: { fontSize: 15, color: color.mutedForeground },
  warning: { color: color.warning },
  grow: { flexGrow: 1, flexShrink: 1 },
  // A row that only tells: 16 in, at least 44 tall.
  info: { gap: 12, minHeight: 44, paddingHorizontal: 16, paddingVertical: 10 },
  // iOS's grouped section: a grey 13 pt heading over its card, a grey 13 pt footer under it.
  section: { gap: 8 },
  sectionTitle: { fontSize: 13, color: color.mutedForeground, paddingHorizontal: 16, textTransform: "uppercase" },
  hint: { fontSize: 13, color: color.mutedForeground, paddingHorizontal: 16 },
  bar: { width: 96, height: 6, borderRadius: 3, backgroundColor: color.divider, overflow: "hidden" },
  fill: { height: "100%", backgroundColor: color.foreground },
  fillWarning: { backgroundColor: color.warning },
});
