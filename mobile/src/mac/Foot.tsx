// The front computer's Usage and Keep awake, a strip of two tiles over the drawer's dock, live as the desktop sidebar
// foot's (sidebar/foot.tsx UsageMenu, KeepAwakeMenu) [phone-polish D38, D53, D120, D134]: Usage the tightest limit of the
// accounts in use, tinted from 80%; Keep awake how it stands, its switch Off or While agents work, a tap choosing when.
import { choose as chooseOption } from "../ask";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Alert, StyleSheet, Switch, Text, View } from "react-native";
import { type Agent, type Limit, resetsWords, stateOf, type SwitchAgent, tightest } from "../../../app/shared/accounts";
import { KEEP_AWAKE } from "../../../app/shared/settings";
import { BarChart, Desktop, Lightbulb } from "../../../app/ui/src/icons";
import { signed } from "../act/act";
import { cached, keep } from "../cache";
import { forMac } from "../compose/state";
import { macNow } from "../link";
import { settingsAsk } from "../lists/Sessions";
import { refusal } from "../powers/powers";
import { color } from "../theme";
import { Tile } from "./Computer";
import { lists } from "./mac";
import { keepSettings, readOrder, settings as saved } from "../settings/state";

type Entry = { label: string; limit: Limit | null };

// shortcut: the desktop's usageEntries (sidebar/foot.tsx) copied, not shared; move it to app/shared/accounts.ts when foot.tsx is next touched on main.
function usageEntries(accounts: readonly SwitchAgent[], agents: readonly Agent[]): Entry[] {
  const entries = accounts.flatMap((each): Entry[] => {
    const agent = agents.find((card) => card.name === each.name);
    if (!each.installed || agent?.enabled === false) return [];
    const inUse = each.accounts?.list.find((account) => account.id === each.accounts?.use);
    if (inUse?.check.signed_in === false || stateOf(agent) === "signIn") return [{ label: each.label, limit: null }];
    const limit = inUse?.check.signed_in ? tightest(inUse.check.usage ?? []) : null;
    return limit ? [{ label: each.label, limit }] : [];
  });
  return entries.sort((a, b) => (b.limit?.used ?? Infinity) - (a.limit?.used ?? Infinity));
}

export function Foot({ name, open, away }: { name: string; open: boolean; away: (go: () => void) => void }) {
  const { run } = forMac();
  const [entries, setEntries] = useState<Entry[]>([]);
  const settings = useSyncExternalStore(saved.subscribe, saved.get);
  const { rows } = useSyncExternalStore(lists.subscribe, lists.get);
  // Read as it opens, as the desktop's Usage reads as its menu opens.
  useEffect(() => {
    if (!open) return;
    const pk = macNow();
    const current = readOrder(pk, "usage");
    setEntries(cached<Entry[]>(pk, "usage") ?? []);
    void Promise.all([run(["accounts", "--cached"]).then((reply) => reply.error === "Not from the phone" ? run(["accounts"]) : reply), run(["agents", "--cached"])]).then(([accounts, agents]) => {
      if (!current() || !accounts.ok) return;
      const next = usageEntries(accounts.agents, agents.ok ? agents.agents : []);
      keep(pk, "usage", next);
      setEntries(next);
    });
    void run(["settings"]).then(keepSettings(pk));
  }, [open, macNow()]);
  const top = entries[0];
  const used = top?.limit?.used ?? 0;
  const alert = top && !top.limit ? color.warning : used >= 90 ? color.destructive : used >= 80 ? color.warning : undefined;
  const now = Date.now();
  const usage = !top ? "No usage yet" : !top.limit ? "Not signed in" : used >= 100 ? "At limit" : `${used}% used`;
  const usageLine = !top ? "No agent has reported usage yet" : top.limit ? [top.limit.name, top.limit.resets !== null ? resetsWords(top.limit.resets, now) : null].filter(Boolean).join(" · ") : undefined;
  // A night holds it whatever the setting, as the daemon does.
  const mode = settings?.awake;
  const night = rows.some((row) => row.overnight?.state === "night");
  const on = night || mode === "always" || (mode !== undefined && mode !== "off" && rows.some((row) => row.works));
  const option = KEEP_AWAKE.find((each) => each.value === mode);
  const awake = on ? "Awake" : mode === "off" ? "Sleeps" : "Not working";
  const set = (value: (typeof KEEP_AWAKE)[number]["value"]) =>
    void signed(["awake", value]).then((reply) => (reply.ok ? settings && saved.set({ ...settings, awake: reply.awake ?? value }) : Alert.alert("Couldn't change Keep awake", refusal(reply))));
  const choose = () =>
    chooseOption("Keep awake", [...KEEP_AWAKE.map((each) => each.label), "More in Settings"], { message: option?.hint, selected: KEEP_AWAKE.findIndex((each) => each.value === mode) }).then((index) => {
      if (index === null) return;
      if (index === KEEP_AWAKE.length) return away(() => settingsAsk.set({ at: { page: "general" } }));
      const picked = KEEP_AWAKE[index];
      if (picked && picked.value !== mode) set(picked.value);
    });
  return (
    <View style={f.strip}>
      <View style={f.head}>
        <Desktop width={15} height={15} color={color.mutedForeground} />
        <Text style={f.name} numberOfLines={1}>{name} · in front</Text>
      </View>
      <View style={f.tiles}>
        <Tile icon={<BarChart width={15} height={15} color={alert ?? color.mutedForeground} />} label={top ? `${top.label} usage` : "Usage"} value={usage} line={usageLine} tint={alert} share={top?.limit ? used : undefined} onPress={() => away(() => settingsAsk.set({ at: { page: "providers" } }))} />
        <Tile icon={<Lightbulb width={15} height={15} color={on ? color.success : color.mutedForeground} />} label="Keep awake" value={awake} line={option?.label} onPress={choose}
          toggle={mode !== undefined ? <Switch accessibilityLabel="Keep awake" value={mode !== "off"} onValueChange={(next) => set(next ? "work" : "off")} trackColor={{ true: color.link }} /> : null} />
      </View>
    </View>
  );
}

const f = StyleSheet.create({
  strip: { paddingHorizontal: 14, paddingTop: 8, gap: 8 },
  head: { flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 6 },
  name: { flexShrink: 1, fontSize: 14, color: color.mutedForeground },
  tiles: { flexDirection: "row", gap: 10 },
});
