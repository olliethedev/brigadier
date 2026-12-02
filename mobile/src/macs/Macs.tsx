// The paired Macs as the desktop's Settings › Connections lists its devices (settings/connections.tsx,
// connections-device.tsx, parts.tsx SettingsPage, components/settings-card.tsx): the page's title with Add at its end,
// then one card, a row each, hairlines between.
import { useSyncExternalStore } from "react";
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { current, nearly, pausedLine, REACH_WORDS, used } from "../../../app/shared/away";
import { CONNECTION_WORDS, sentAt } from "../../../app/shared/words";
import type { Mac } from "../../modules/link";
import { macNow, way, ways } from "../link";
import { DialogButton } from "../Button";
import { Legal, problems } from "../Notice";
import type { Problem } from "../pair/pair";
import { color, fontWeight, radius, space, text } from "../theme";
import { allMacs, isMac } from "../pair/pair";
import { macWord } from "../../../app/shared/files";

/**
 * `seen`: the relay says the Mac is offline, and when it was last there (unix s, 0 if never). `paused`: the relay
 * carries none of its streams until then (0: no date).
 */
export type Status = "connecting" | "connected" | Problem | "cancelled" | { seen: number } | { paused: number };

const said = (s: Status, name: string, mac: boolean) =>
  typeof s === "object" ? ("paused" in s ? pausedLine(s.paused, name) : s.seen ? `Offline · last online ${sentAt(s.seen * 1000)}` : "Offline")
  : s === "connected" ? CONNECTION_WORDS.ready : s === "connecting" ? CONNECTION_WORDS.connecting : s === "cancelled" ? "Not connected" : problems(mac)[s].title;

/** The paired Macs: each one's name, how it stands, Open or Try again, and Forget this Mac, as a device's row and its Revoke access. */
export function Macs({ macs, status, onConnect, onForget, onAdd }: {
  macs: Mac[];
  status: Record<string, Status>;
  onConnect: (mac: Mac) => void;
  onForget: (mac: Mac) => void;
  onAdd: () => void;
}) {
  // The words' share of a row grows with the text size, so a large one puts the buttons under them, not a word in half.
  const words = { minWidth: `${Math.min(100, 35 * useWindowDimensions().fontScale)}%` } as const;
  // How the Mac signed in to is reached, and its relay use; changed only on the Mac [D11, D18].
  const { via, usage: last } = useSyncExternalStore(way.subscribe, way.get);
  // Each computer's own way, its link beside the others' [phone-polish D25].
  const routes = useSyncExternalStore(ways.subscribe, ways.get);
  const on = macs.find((mac) => mac.pk === macNow() && status[mac.pk] === "connected");
  const usage = last && current(last);
  const share = usage?.ceiling ? Math.min(100, (usage.used / usage.ceiling) * 100) : 0;
  return (
    <ScrollView style={st.page} contentContainerStyle={st.column} contentInsetAdjustmentBehavior="automatic">
      <View style={st.header}>
        <Text accessibilityRole="header" style={st.title}>{allMacs(macs.map((mac) => mac.pk)) ? "Your Macs" : "Your computers"}</Text>
        <DialogButton title={CONNECTION_WORDS.add} size="sm" onPress={onAdd} />
      </View>
      <View style={st.card}>
        {macs.map((mac, index) => {
          const s = status[mac.pk] ?? "cancelled";
          return (
            <View key={mac.pk} style={st.row}>
              <View style={[st.rowText, words]}>
                <Text style={st.rowTitle}>{mac.name}</Text>
                {/* Paused: the desktop's Away from home notice, its row's description in warning. */}
                <Text style={[st.rowLine, typeof s === "object" && "paused" in s && st.warning]}>
                  {s === "connected" && routes[mac.pk]?.via ? `${CONNECTION_WORDS.ready} · ${REACH_WORDS.routeNames[routes[mac.pk].via!]}` : said(s, mac.name, isMac(mac.pk))}
                </Text>
              </View>
              {s === "connected" && <DialogButton title="Open" variant="soft" size="sm" onPress={() => onConnect(mac)} />}
              {s !== "connected" && s !== "connecting" && <DialogButton title="Try again" variant="soft" size="sm" onPress={() => onConnect(mac)} />}
              <DialogButton title={`Forget this ${macWord(isMac(mac.pk))}`} variant="soft" size="sm" onPress={() => onForget(mac)} />
              {index < macs.length - 1 && <View pointerEvents="none" style={st.hair} />}
            </View>
          );
        })}
      </View>
      {on && via && (
        <View style={st.section}>
          <Text accessibilityRole="header" style={st.sectionTitle}>{REACH_WORDS.connection}</Text>
          <View style={st.card}>
            <View style={st.row}>
              <Text style={[st.rowTitle, st.grow]}>{REACH_WORDS.nowOn}</Text>
              <Text style={st.rowLine}>{REACH_WORDS.routeNames[via]}</Text>
              {usage && <View pointerEvents="none" style={st.hair} />}
            </View>
            {usage && (
              <View style={st.row}>
                <View style={[st.rowText, st.grow]}>
                  <Text style={st.rowTitle}>{REACH_WORDS.relayUse}</Text>
                  <Text style={[st.rowLine, (usage.paused !== null || nearly(usage)) && st.warning]}>{usage.paused !== null ? pausedLine(usage.paused === "budget" ? 0 : usage.until, on.name) : used(usage)}</Text>
                </View>
                {usage.ceiling > 0 && (
                  <View accessibilityLabel="Used this month" accessibilityValue={{ min: 0, max: 100, now: Math.round(share) }} style={st.bar}>
                    <View style={[st.fill, { width: `${share}%` }, (usage.paused !== null || share >= 80) && st.fillWarning]} />
                  </View>
                )}
              </View>
            )}
          </View>
          <Text style={st.hint}>{REACH_WORDS.changeOn(isMac(on.pk))}</Text>
        </View>
      )}
      <Legal />
    </ScrollView>
  );
}

const st = StyleSheet.create({
  // SettingsPage: px-5, its header py-3 gap-4, its title text-page-title medium, its sections pt-5 below; pb-12.
  page: { flex: 1, backgroundColor: color.background },
  column: { paddingHorizontal: space(5), paddingBottom: space(12), gap: space(5) },
  header: { flexDirection: "row", alignItems: "flex-start", gap: space(4), paddingVertical: space(3) },
  title: { ...text.pageTitle, fontWeight: fontWeight.medium, color: color.foreground, flex: 1 },
  // SettingsCard: rounded-settings, border-divider, bg-card; its rows' hairlines 16 in.
  card: { borderRadius: radius.settings, borderWidth: 1, borderColor: color.divider, backgroundColor: color.card, overflow: "hidden" },
  hair: { position: "absolute", start: space(4), end: space(4), bottom: 0, height: 1, backgroundColor: color.divider },
  // DeviceRow: items-center gap-3 px-4 py-3; RowText: text-label medium over text-xs quiet, 4 apart.
  // Wraps its buttons under the words when a large text size leaves no room beside them.
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space(3), paddingHorizontal: space(4), paddingVertical: space(3) },
  rowText: { flexGrow: 1, flexShrink: 1, flexBasis: "40%", gap: space(1) },
  rowTitle: { ...text.label, fontWeight: fontWeight.medium, color: color.foreground },
  rowLine: { ...text.xs, color: color.quietForeground },
  warning: { color: color.warning },
  grow: { flexGrow: 1, flexShrink: 1 },
  // SettingsSection: its title text-label medium, 12 above the card; the hint text-xs quiet under it.
  section: { gap: space(3) },
  sectionTitle: { ...text.label, fontWeight: fontWeight.medium, color: color.foreground },
  hint: { ...text.xs, color: color.quietForeground, paddingHorizontal: space(1) },
  // UsageBar: h-1.5 w-32 rounded-full, its fill foreground (warning from 80%).
  bar: { width: space(24), height: 6, borderRadius: 3, backgroundColor: color.divider, overflow: "hidden" },
  fill: { height: "100%", backgroundColor: color.foreground },
  fillWarning: { backgroundColor: color.warning },
});
