import { useState } from "react";

import { current, nearly, nearlyLine, pausedLine, type Usage, used } from "../../../shared/away";
import { CONNECTION_WORDS } from "../../../shared/words";
import { cx } from "../components/cx";
import { type Choice, Segmented } from "../components/segmented";
import { SettingsCard } from "../components/settings-card";
import { SettingsRow } from "../components/settings-row";
import { Switch } from "../components/switch";
import { UsageBar } from "../components/usage-bar";
import { run } from "../onboarding/api";
import { useSave } from "./general";
import { SettingsSection } from "./parts";

/** `remote status`'s relay: what is chosen, the address the gateway was given, and how its socket is. `closed` is null until it closes once; `usage` until the relay first says it. */
export type Relay = { mode: Mode; url: string | null; ready: boolean; room: string | null; seen: number; closed: number | null; usage: Usage | null };

type Mode = "off" | "hosted";

/** `remote status`'s push: its own switch, apart from the relay's (relay-wire rev 4). */
export type Push = { on: boolean };

export const AWAY_ROW = { label: "Away from home", description: "Reach this computer through a relay when your phone isn't on the same Wi-Fi", section: "Away from home" } as const;

const MODES: readonly Choice<Mode>[] = [
  { value: "off", label: "Off" },
  { value: "hosted", label: "Brigadier's relay" },
];

/** The relay's close codes the computer can do something about; 0 is the gateway's own, for no answer. */
const CLOSED: Record<number, string> = {
  0: "Can't reach the relay",
  4402: "The relay has paused this computer's connections",
  4403: "This relay doesn't admit this computer yet",
  4409: "Another computer used this computer's relay room",
};

/** This month's relayed bytes against the ceiling, and the notice from 80% and at the ceiling (or a spent budget). */
function UsageRow({ usage: last }: { usage: Usage }) {
  const usage = current(last);
  const paused = usage.paused !== null;
  const share = usage.ceiling ? Math.min(100, (usage.used / usage.ceiling) * 100) : 0;
  const notice = paused ? pausedLine(usage.paused === "budget" ? 0 : usage.until) : nearly(usage) ? nearlyLine(usage) : null;
  return (
    <SettingsRow
      label={used(usage)}
      description={notice && <span className={cx(paused && "text-warning")}>{notice}</span>}
    >
      {usage.ceiling > 0 && <UsageBar value={share} fill={paused || share >= 80 ? "bg-warning" : "bg-foreground"} label="Used this month" className="w-40" />}
    </SettingsRow>
  );
}

/** Settings › Connections › Away from home: no relay or Brigadier's; how its socket is, and its room. `offline`: the daemon's status can't be read now, so the last one isn't shown as current. */
export function AwaySection({ relay, push, load, offline }: { relay: Relay; push: Push; load: () => Promise<unknown>; offline: boolean }) {
  // A choice shown before the daemon has it.
  const [picked, setPicked] = useState<Mode | null>(null);
  const [busy, setBusy] = useState(false);
  const save = useSave();
  // The switch shows its new place at once, until the daemon's status has it.
  const [pushing, setPushing] = useState<boolean | null>(null);
  const pushSave = useSave();
  const pushOn = pushing ?? push.on;
  const togglePush = (on: boolean) => {
    setPushing(on);
    pushSave.run(() =>
      run(["remote", "push", on ? "on" : "off"])
        .then(load)
        .finally(() => setPushing(null)),
    );
  };
  const mode = picked ?? relay.mode;
  const choose = (next: Mode) => {
    if (next === relay.mode) return;
    setPicked(next);
    setBusy(true);
    save.run(() =>
      run(["remote", "relay", next])
        .then(load)
        .finally(() => {
          setPicked(null);
          setBusy(false);
        }),
    );
  };
  const shown = picked === null && relay.mode !== "off" && !offline;
  const state = busy ? CONNECTION_WORDS.connecting : relay.ready ? CONNECTION_WORDS.ready : relay.closed === null ? CONNECTION_WORDS.connecting : (CLOSED[relay.closed] ?? `The relay closed the connection (${relay.closed})`);
  return (
    <SettingsSection title={AWAY_ROW.label} description={AWAY_ROW.description} setting={AWAY_ROW.label}>
      <SettingsCard>
        <SettingsRow
          label="Relay"
          description={
            shown || busy ? (
              <span data-slot="relay-state" className={cx(!busy && !relay.ready && relay.closed !== null && "text-warning")}>
                {state}
                {relay.room && ` · Room ${relay.room.slice(0, 12)}…`}
              </span>
            ) : mode === "off" ? (
              "Your phone reaches this computer only on the same Wi-Fi"
            ) : undefined
          }
          error={save.error}
        >
          <Segmented label="Relay" value={mode} options={MODES} disabled={busy || offline} onChange={choose} />
        </SettingsRow>
        {shown && relay.usage && <UsageRow usage={relay.usage} />}
        <SettingsRow
          label="Notifications"
          description="Paired phones hear when a session needs you or is done, also with the relay off. Only your phone can read them."
          error={pushSave.error}
        >
          <Switch aria-label="Notifications" checked={pushOn} disabled={offline} onCheckedChange={togglePush} />
        </SettingsRow>
      </SettingsCard>
    </SettingsSection>
  );
}
