import { useState } from "react";

import { current, nearly, nearlyLine, pausedLine, REACH_WORDS, type Usage, used } from "../../../shared/away";
import { CONNECTION_WORDS } from "../../../shared/words";
import { Button } from "../components/button";
import { cx } from "../components/cx";
import { type Choice, Segmented } from "../components/segmented";
import { SettingsCard } from "../components/settings-card";
import { SettingsRow } from "../components/settings-row";
import { Switch } from "../components/switch";
import { UsageBar } from "../components/usage-bar";
import { run } from "../onboarding/api";
import { MAC } from "../onboarding/parts";
import { useSave } from "./general";
import { LicenceRows } from "./licence";
import { SettingsSection } from "./parts";

/** `remote status`'s relay: what is chosen, the address the gateway was given, and how its socket is. `closed` is null until it closes once; `usage` until the relay first says it. */
export type Relay = { mode: Mode; url: string | null; ready: boolean; room: string | null; seen: number; closed: number | null; usage: Usage | null };

type Mode = "off" | "hosted" | "tailscale";

/** `remote status`'s tailscale: whether it is on this computer, and its tailnet address while connected. */
export type Tailscale = { installed: boolean; address: string | null };

/** `remote status`'s push: its own switch, apart from the relay's (relay-wire rev 4). */
export type Push = { on: boolean; knows_away: boolean };

export const AWAY_ROW = { label: REACH_WORDS.away, description: REACH_WORDS.awayLine(MAC), section: REACH_WORDS.away } as const;
/** The route choice, for Settings search: its options' names find it. */
export const ROUTE_ROW = { label: REACH_WORDS.route, description: Object.values(REACH_WORDS.routes).join(", "), section: REACH_WORDS.away } as const;

const MODES: readonly Choice<Mode>[] = (["off", "hosted", "tailscale"] as const).map((value) => ({ value, label: REACH_WORDS.routes[value] }));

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

/** Settings › Connections › Away from home: off, Brigadier's relay or Tailscale; how its socket is, and its room. `offline`: the daemon's status can't be read now, so the last one isn't shown as current. */
export function AwaySection({ relay, push, tailscale, load, offline }: { relay: Relay; push: Push; tailscale: Tailscale; load: () => Promise<unknown>; offline: boolean }) {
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
  const shown = picked === null && relay.mode === "hosted" && !offline;
  const state = busy ? CONNECTION_WORDS.connecting : relay.ready ? CONNECTION_WORDS.ready : relay.closed === null ? CONNECTION_WORDS.connecting : (CLOSED[relay.closed] ?? `The relay closed the connection (${relay.closed})`);
  return (
    <SettingsSection title={AWAY_ROW.label} description={AWAY_ROW.description} setting={AWAY_ROW.label}>
      <SettingsCard>
        <SettingsRow
          label={REACH_WORDS.route}
          description={
            mode === "tailscale" && !busy && !offline ? (
              tailscale.address ? (
                REACH_WORDS.tailnetAt(tailscale.address)
              ) : (
                <span className="text-warning">
                  {tailscale.installed ? REACH_WORDS.tailscaleSignIn : REACH_WORDS.noTailscale(MAC)}
                  {!tailscale.installed && (
                    <>
                      {" "}
                      <Button variant="link-blue" size="inline" nativeButton={false} render={<a href="https://tailscale.com/download" target="_blank" rel="noreferrer" />}>
                        {REACH_WORDS.getTailscale}
                      </Button>
                    </>
                  )}
                </span>
              )
            ) : shown || busy ? (
              <span data-slot="relay-state" className={cx(!busy && !relay.ready && relay.closed !== null && "text-warning")}>
                {state}
                {relay.room && ` · Room ${relay.room.slice(0, 12)}…`}
              </span>
            ) : mode === "off" ? (
              REACH_WORDS.offLine(MAC)
            ) : undefined
          }
          error={save.error}
        >
          <Segmented label={REACH_WORDS.route} value={mode} options={MODES} disabled={busy || offline} onChange={choose} />
        </SettingsRow>
        {shown && relay.usage && <UsageRow usage={relay.usage} />}
        {picked === null && relay.mode === "hosted" && <LicenceRows offline={offline} />}
        <SettingsRow
          label="Notifications"
          description={
            <>
              Paired phones hear when a session needs you or is done, also with the relay off. Only your phone can read them.
              {push.knows_away === false && <span className="block">{REACH_WORDS.pushAlways}</span>}
            </>
          }
          error={pushSave.error}
        >
          <Switch aria-label="Notifications" checked={pushOn} disabled={offline} onCheckedChange={togglePush} />
        </SettingsRow>
      </SettingsCard>
    </SettingsSection>
  );
}
