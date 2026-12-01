// The paired Macs as the desktop's Settings › Connections lists its devices (settings/connections.tsx,
// connections-device.tsx), in iOS's own list look: a large title with Add as a glass round button at its end, then one
// inset group, a row each: its name and how it stands; a tap opens it, its ⋯ and a hold offer Forget.
import { useSyncExternalStore } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Button as UIButton, ContextMenu, Host, Menu, RNHostView } from "@expo/ui/swift-ui";
import { buttonStyle, controlSize, labelStyle } from "@expo/ui/swift-ui/modifiers";
import { SymbolView } from "expo-symbols";
import { current, nearly, pausedLine, REACH_WORDS, used } from "../../../app/shared/away";
import { CONNECTION_WORDS, sentAt } from "../../../app/shared/words";
import type { Mac } from "../../modules/link";
import { macNow, way, ways } from "../link";
import { Legal, problems } from "../Notice";
import type { Problem } from "../pair/pair";
import { color } from "../theme";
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

/** The paired Macs: each one's name and how it stands; a tap is Open or Try again; its ⋯ or a hold, Forget this Mac, as a device's row and its Revoke access. */
export function Macs({ macs, status, onConnect, onForget, onAdd }: {
  macs: Mac[];
  status: Record<string, Status>;
  onConnect: (mac: Mac) => void;
  onForget: (mac: Mac) => void;
  onAdd: () => void;
}) {
  // How the Mac signed in to is reached, and its relay use; changed only on the Mac [D11, D18].
  const { via, usage: last } = useSyncExternalStore(way.subscribe, way.get);
  // Each computer's own way, its link beside the others' [phone-polish D25].
  const routes = useSyncExternalStore(ways.subscribe, ways.get);
  const on = macs.find((mac) => mac.pk === macNow() && status[mac.pk] === "connected");
  const usage = last && current(last);
  const share = usage?.ceiling ? Math.min(100, (usage.used / usage.ceiling) * 100) : 0;
  const line = (s: Status, mac: Mac) => (s === "connected" && routes[mac.pk]?.via ? `${CONNECTION_WORDS.ready} · ${REACH_WORDS.routeNames[routes[mac.pk].via!]}` : said(s, mac.name, isMac(mac.pk)));
  return (
    <ScrollView style={st.page} contentContainerStyle={st.column} contentInsetAdjustmentBehavior="automatic">
      <View style={st.header}>
        <Text accessibilityRole="header" style={st.title}>{allMacs(macs.map((mac) => mac.pk)) ? "Your Macs" : "Your computers"}</Text>
        <Host matchContents>
          <UIButton label={CONNECTION_WORDS.add} systemImage="plus" onPress={onAdd} modifiers={[labelStyle("iconOnly"), buttonStyle("glass"), controlSize("large")]} />
        </Host>
      </View>
      <View style={st.card}>
        {macs.map((mac, index) => {
          const s = status[mac.pk] ?? "cancelled";
          // Connected, a tap is Open; not, Try again; while it connects, nothing.
          const open = s === "connected" ? "Open" : s === "connecting" ? null : "Try again";
          const forget = `Forget this ${macWord(isMac(mac.pk))}`;
          const items = [
            ...(open ? [<UIButton key="open" label={open} systemImage={open === "Open" ? "arrow.right.circle" : "arrow.clockwise"} onPress={() => onConnect(mac)} />] : []),
            <UIButton key="forget" label={forget} systemImage="trash" role="destructive" onPress={() => onForget(mac)} />,
          ];
          return (
            <View key={mac.pk} style={st.row}>
              <Host matchContents={{ vertical: true }} style={{ flex: 1 }}>
                <ContextMenu>
                  <ContextMenu.Items>{items}</ContextMenu.Items>
                  <ContextMenu.Trigger>
                    <RNHostView matchContents={{ vertical: true }}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`${mac.name}, ${line(s, mac)}`}
                        accessibilityHint={open ?? undefined}
                        accessibilityActions={[{ name: "forget", label: forget }]}
                        onAccessibilityAction={() => onForget(mac)}
                        disabled={!open}
                        onPress={() => onConnect(mac)}
                        style={({ pressed }) => [st.rowPress, pressed && st.pressed]}
                      >
                        <View style={st.rowText}>
                          <Text style={st.rowTitle}>{mac.name}</Text>
                          {/* Paused: the desktop's Away from home notice, its row's description in warning. */}
                          <Text style={[st.rowLine, typeof s === "object" && "paused" in s && st.warning]}>{line(s, mac)}</Text>
                        </View>
                        {open && <SymbolView name="chevron.right" size={14} weight="semibold" tintColor={color.faintForeground} />}
                      </Pressable>
                    </RNHostView>
                  </ContextMenu.Trigger>
                </ContextMenu>
              </Host>
              <View style={st.more}>
                <Host matchContents>
                  <Menu label={`${mac.name}, actions`} systemImage="ellipsis.circle" modifiers={[labelStyle("iconOnly")]}>{items}</Menu>
                </Host>
              </View>
              {index < macs.length - 1 && <View pointerEvents="none" style={st.hair} />}
            </View>
          );
        })}
      </View>
      {on && via && (
        <View style={st.section}>
          <Text accessibilityRole="header" style={st.sectionTitle}>{REACH_WORDS.connection}</Text>
          <View style={st.card}>
            <View style={[st.row, st.info]}>
              <Text style={[st.rowTitle, st.grow]}>{REACH_WORDS.nowOn}</Text>
              <Text style={st.rowLine}>{REACH_WORDS.routeNames[via]}</Text>
              {usage && <View pointerEvents="none" style={st.hair} />}
            </View>
            {usage && (
              <View style={[st.row, st.info]}>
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
  // iOS's inset-grouped list on black: a large title, the group rounded 12 and 16 in, rows at least 44 tall.
  page: { flex: 1, backgroundColor: "#000" },
  column: { paddingHorizontal: 16, paddingBottom: 48, gap: 20 },
  header: { flexDirection: "row", alignItems: "center", gap: 16, paddingTop: 12, paddingHorizontal: 4 },
  title: { fontSize: 34, fontWeight: "700", color: color.foreground, flex: 1 },
  card: { borderRadius: 12, backgroundColor: color.composer, overflow: "hidden" },
  hair: { position: "absolute", left: 16, right: 0, bottom: 0, height: StyleSheet.hairlineWidth, backgroundColor: color.divider },
  row: { flexDirection: "row", alignItems: "center" },
  rowPress: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 60, paddingLeft: 16, paddingRight: 8, paddingVertical: 10 },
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
  more: { width: 44, minHeight: 44, alignItems: "center", justifyContent: "center", marginRight: 4 },
});
