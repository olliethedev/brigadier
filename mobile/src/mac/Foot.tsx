// The drawer's Usage and Keep awake, live as the desktop sidebar foot's (sidebar/foot.tsx UsageMenu, KeepAwakeMenu)
// [phone-polish D38, D53]: Usage the tightest limit of the accounts in use, tinted from 80%; Keep awake how it stands,
// lit while it holds the computer, a tap choosing when.
import { type ComponentType, type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { ActionSheetIOS, Alert } from "react-native";
import { type Agent, type Limit, resetsWords, stateOf, type SwitchAgent, tightest } from "../../../app/shared/accounts";
import { KEEP_AWAKE } from "../../../app/shared/settings";
import { BarChart, type IconProps, Lightbulb, ThumbMixed } from "../../../app/ui/src/icons";
import { signed } from "../act/act";
import { cached, keep } from "../cache";
import { forMac } from "../compose/state";
import { macNow } from "../link";
import { settingsAsk } from "../lists/Sessions";
import { refusal } from "../powers/powers";
import { color } from "../theme";
import { Feedback, openFeedback } from "../feedback/Feedback";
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

/** The drawer's row, passed in: the drawer's own file holds it. */
type Row = (props: { icon: ComponentType<IconProps>; iconTint?: string; dot?: string; label: string; line?: string; onPress: () => void }) => ReactNode;

export function Foot({ open, Item, away }: { open: boolean; Item: Row; away: (go: () => void) => void }) {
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
  const usage = !top ? "No agent has reported usage yet" : !top.limit ? `${top.label} · Not signed in` : `${top.label} · ${used >= 100 ? "At limit" : `${top.limit.name} ${used}% used`}${top.limit.resets !== null ? ` · ${resetsWords(top.limit.resets, now)}` : ""}`;
  // A night holds it whatever the setting, as the daemon does.
  const mode = settings?.awake;
  const night = rows.some((row) => row.overnight?.state === "night");
  const on = night || mode === "always" || (mode !== undefined && mode !== "off" && rows.some((row) => row.works));
  const option = KEEP_AWAKE.find((each) => each.value === mode);
  const awake = on ? "Awake now" : mode === "off" ? "Sleeps as it normally would" : "No agent is working";
  const choose = () =>
    ActionSheetIOS.showActionSheetWithOptions(
      { title: "Keep awake", message: option?.hint, options: [...KEEP_AWAKE.map((each) => (each.value === mode ? `✓ ${each.label}` : each.label)), "More in Settings", "Cancel"], cancelButtonIndex: KEEP_AWAKE.length + 1 },
      (index) => {
        if (index === KEEP_AWAKE.length) return away(() => settingsAsk.set({ at: { page: "general" } }));
        const picked = KEEP_AWAKE[index];
        if (!picked || picked.value === mode) return;
        void signed(["awake", picked.value]).then((reply) => (reply.ok ? settings && saved.set({ ...settings, awake: reply.awake ?? picked.value }) : Alert.alert("Couldn't change Keep awake", refusal(reply))));
      },
    );
  return (
    <>
      <Item icon={BarChart} iconTint={alert} dot={alert} label="Usage" line={usage} onPress={() => away(() => settingsAsk.set({ at: { page: "providers" } }))} />
      <Item icon={ThumbMixed} label="Feedback" onPress={() => away(openFeedback)} />
      <Feedback />
      <Item icon={Lightbulb} dot={on ? color.foreground : undefined} label="Keep awake" line={option ? `${option.label} · ${awake}` : undefined} onPress={choose} />
    </>
  );
}
