import { type ReactNode, useEffect, useRef, useState } from "react";

import { Button } from "../components/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../components/dialog";
import { EmptyState } from "../components/empty-state";
import { ErrorLine } from "../components/error-line";
import { SettingsCard } from "../components/settings-card";
import { SettingsRow } from "../components/settings-row";
import { StateDot } from "../components/state-dot";
import { Switch } from "../components/switch";
import { current, REACH_WORDS } from "../../../shared/away";
import { checkWords, codeWords, CONNECTION_WORDS } from "../../../shared/words";
import { CheckCircle, Desktop, Reload } from "../icons";
import { errorText, run } from "../onboarding/api";
import { useSave } from "./general";
import { AWAY_ROW, AwaySection, ROUTE_ROW, type Push, type Relay, type Tailscale } from "./connections-away";
import { type Device, DeviceRow } from "./connections-device";
import { HERE, MAC } from "../onboarding/parts";
import { SettingsPage, SettingsSection } from "./parts";

/** The Connections page's rows, for the page and for Settings search (the reference's words, design §1) [D45]. */
export const CONNECTIONS_ROWS = {
  devices: { label: REACH_WORDS.phones, description: REACH_WORDS.connect, section: REACH_WORDS.phones },
  allow: { label: "Allow connections", section: REACH_WORDS.control(MAC) },
  away: AWAY_ROW,
  route: ROUTE_ROW,
  awake: { label: `Keep ${HERE} awake`, description: "Prevent sleep when this computer is plugged in and remote access is enabled", section: "Other settings" },
} as const;

/** `brigadier remote status`, as the daemon says it (lane A's M2a). */
type Status = {
  on: boolean;
  port: number | null;
  /** Where a phone finds this computer: its local-network addresses, and its tailnet one while Tailscale is the way. */
  addresses: string[];
  name: string;
  offer: { url: string; code: string | null; svg: string; expires: number } | null;
  pending: { device: string; check: string } | null;
  warning: "reused" | null;
  devices: Device[];
  /** null until the daemon can hold the Mac awake for the phone (M5): the toggle hides. */
  awake: boolean | null;
  relay: Relay;
  push: Push;
  tailscale: Tailscale;
  /** Windows: whether Windows Firewall lets phones in to the gateway; null elsewhere, or before it first starts. */
  firewall: boolean | null;
  /** Why the gateway last failed to start, in the daemon's words. */
  unable: string | null;
  /** Whether this network is told of the computer while the gateway runs (Linux without Avahi: no). */
  announced: boolean;
};

/** Where Add is: the card, the Allow question, the QR, the "You're connected" card. The check is the daemon's `pending`. */
type Step = "allow" | "qr" | "connected";

const STATUS_MS = 1000;
// A fresh offer this long before the shown one expires.
const REFRESH_MS = 60_000;
const AUTO_MS = 10_000;

const remote = (...args: string[]) => run(["remote", ...args]);

/** The page's glance: whether a phone can reach this computer now, and how. */
function reach({ on, port, addresses, relay, tailscale, unable, firewall }: Status): [tone: "ready" | "needs" | "off", line: string] {
  if (!on) return ["off", REACH_WORDS.off(MAC)];
  // Off macOS (D131): why the gateway can't start there, e.g. an older Linux.
  if (port === null && unable && !MAC) return ["needs", unable];
  // On, but the gateway isn't listening yet (or failed to start): nothing can reach it.
  if (port === null) return ["needs", CONNECTION_WORDS.connecting];
  // Windows without its firewall rule (D132): this Wi-Fi and the tailnet are kept out, the relay isn't.
  if (firewall === false) {
    const relayUp = relay.mode === "hosted" && relay.ready && !(relay.usage && current(relay.usage).paused !== null);
    return relayUp ? ["ready", REACH_WORDS.relayOnly] : ["needs", REACH_WORDS.firewallBlocked];
  }
  // No address to be found at, and no relay carrying it: no phone can reach it.
  if (addresses.length === 0 && !(relay.mode === "hosted" && relay.ready)) return ["needs", REACH_WORDS.noNetwork(MAC)];
  if (relay.mode === "hosted") {
    if (relay.usage && current(relay.usage).paused !== null) return ["needs", REACH_WORDS.relayPaused];
    if (relay.ready) return ["ready", REACH_WORDS.viaRelay];
    return relay.closed === null ? ["ready", REACH_WORDS.relayConnecting] : ["needs", REACH_WORDS.relayDown];
  }
  if (relay.mode === "tailscale") return tailscale.address ? ["ready", REACH_WORDS.viaTailnet] : ["needs", tailscale.installed ? REACH_WORDS.tailscaleOff : REACH_WORDS.tailscaleMissing(MAC)];
  return ["ready", REACH_WORDS.wifiOnly];
}

/**
 * Settings › Connections [D45, beat-competitors D128]: whether a phone can reach this computer and how, Allow connections, the paired phones, and
 * Connect a phone's steps (Allow, the QR, the check both screens show, You're connected). The daemon's status, read every second
 * while the page shows; it pushes nothing. Only with BRIGADIER_REMOTE=1 (pages.ts).
 */
export function ConnectionsPage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [wanted, setWanted] = useState<boolean | null>(null);
  const [step, setStep] = useState<Step | null>(null);
  // Revoked here, hidden until the daemon's list drops them.
  const [revoked, setRevoked] = useState<ReadonlySet<string>>(new Set());
  const save = useSave();
  const awakeSave = useSave();
  const firewallSave = useSave();
  // Windows' prompt is up until it is answered: one at a time.
  const [asking, setAsking] = useState(false);
  const allowFirewall = () => {
    setAsking(true);
    firewallSave.run(() => remote("firewall").then(load).finally(() => setAsking(false)));
  };
  // Polls, refreshes and reloads overlap: a reply older than one already shown is dropped.
  const asked = useRef(0);
  const shown = useRef(0);
  const fresh = (n: number) => n > shown.current && ((shown.current = n), true);
  const load = () => {
    const n = ++asked.current;
    return remote("status").then(
      (reply) => {
        if (!fresh(n)) return;
        const next = reply as Status;
        setStatus(next);
        setError(null);
        // Once the daemon's list drops a revoked device, stop hiding its id: the same phone may pair again.
        setRevoked((last) => (last.size ? new Set([...last].filter((id) => next.devices.some((device) => device.id === id))) : last));
      },
      (cause: unknown) => fresh(n) && setError(errorText(cause)),
    );
  };
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), STATUS_MS);
    return () => clearInterval(timer);
  }, []);
  const on = wanted ?? status?.on ?? false;
  const devices = (status?.devices ?? []).filter((device) => !revoked.has(device.id));
  const allow = (next: boolean) => {
    setWanted(next);
    save.run(() => remote(next ? "on" : "off").then(load).finally(() => setWanted(null)));
  };
  const revoke = (id: string) => {
    setRevoked((last) => new Set(last).add(id));
    save.run(() =>
      remote("revoke", id)
        .then(load)
        .catch((cause: unknown) => {
          setRevoked((last) => new Set([...last].filter((each) => each !== id)));
          throw cause;
        }),
    );
  };
  const add = () => setStep(on ? "qr" : "allow");
  const awake = status?.awake ?? null;
  const awakeRow =
    awake === null ? null : (
      <SettingsRow label={CONNECTIONS_ROWS.awake.label} description={CONNECTIONS_ROWS.awake.description} error={awakeSave.error}>
        <Switch aria-label={CONNECTIONS_ROWS.awake.label} checked={awake} onCheckedChange={(next) => awakeSave.run(() => remote("awake", next ? "on" : "off").then(load))} />
      </SettingsRow>
    );
  // While status can't be read the last glance would be stale: the error line says what is wrong instead.
  const glance = status && !error ? reach(status) : null;
  return (
    <SettingsPage title="Connections">
      <SettingsSection title={CONNECTIONS_ROWS.allow.section} setting={CONNECTIONS_ROWS.allow.label}>
        <ErrorLine error={error} />
        {status && (
          <SettingsCard>
            <SettingsRow
              label={CONNECTIONS_ROWS.allow.label}
              description={
                glance && (
                  <>
                    <span data-slot="remote-reach" className="flex items-center gap-2">
                      <StateDot tone={glance[0]} />
                      {glance[1]}
                    </span>
                    {status.port !== null && status.announced === false && <span className="block">{REACH_WORDS.unannounced}</span>}
                  </>
                )
              }
              error={save.error}
            >
              <Switch aria-label={CONNECTIONS_ROWS.allow.label} checked={on} disabled={wanted !== null} onCheckedChange={allow} />
            </SettingsRow>
            {status.firewall === false && (
              <SettingsRow label={REACH_WORDS.firewall} description={REACH_WORDS.firewallLine} error={firewallSave.error}>
                <Button size="sm" variant="secondary" disabled={asking} onClick={allowFirewall}>
                  {REACH_WORDS.firewallAllow}
                </Button>
              </SettingsRow>
            )}
          </SettingsCard>
        )}
      </SettingsSection>
      {status && (
        <SettingsSection
          title={CONNECTIONS_ROWS.devices.label}
          setting={CONNECTIONS_ROWS.devices.label}
          actions={
            devices.length > 0 && (
              <Button size="sm" variant="secondary" onClick={add}>
                {REACH_WORDS.connect}
              </Button>
            )
          }
        >
          {devices.length === 0 ? (
            <div className="flex flex-col items-center gap-3 pb-2">
              <EmptyState variant="centered" icon={Desktop} title={REACH_WORDS.emptyTitle(MAC)} detail={REACH_WORDS.emptyLine} className="pb-0" />
              <Button size="sm" autoFocus onClick={add}>
                {REACH_WORDS.connect}
              </Button>
            </div>
          ) : (
            <SettingsCard>
              {devices.map((device) => (
                <DeviceRow key={device.id} device={device} stale={!device.learned} revoke={() => revoke(device.id)} load={load} />
              ))}
            </SettingsCard>
          )}
        </SettingsSection>
      )}
      {status && on && <AwaySection relay={status.relay} push={status.push} tailscale={status.tailscale} load={load} offline={error !== null} />}
      {awakeRow && (
        <SettingsSection title="Other settings">
          <SettingsCard>{awakeRow}</SettingsCard>
        </SettingsSection>
      )}
      {status && (
        <AddDialog
          status={status}
          step={step}
          setStep={setStep}
          allow={() => remote("on").then(load)}
          load={load}
          awakeRow={awakeRow}
          error={error}
        />
      )}
    </SettingsPage>
  );
}

/** Add's steps as one dialog; the daemon's pending check opens it wherever Add was left. */
function AddDialog({ status, step, setStep, allow, load, awakeRow, error }: { status: Status; step: Step | null; setStep: (step: Step | null) => void; allow: () => Promise<unknown>; load: () => Promise<unknown>; awakeRow: ReactNode; error: string | null }) {
  const act = useSave();
  // A check from before the daemon stopped answering can't be answered: let it close.
  const pending = error ? null : status.pending;
  const shown = pending ? "check" : step;
  const close = () => setStep(null);
  return (
    <Dialog open={shown !== null} onOpenChange={(open) => !open && !pending && close()}>
      <DialogContent data-dialog="remote-add" showCloseButton={shown !== "check"} frame="max-w-dialog gap-5 p-6 text-center">
        {shown === "allow" && (
          <>
            <Head title="Allow devices to control this computer?" line="This lets authorized devices, such as your phone, connect to Brigadier and control this computer remotely" />
            <ErrorLine error={act.error} />
            <div className="flex justify-center gap-2">
              <Button onClick={() => act.run(() => allow().then(() => setStep("qr")))}>Allow</Button>
            </div>
          </>
        )}
        {shown === "qr" && <Offer status={status} load={load} error={error} />}
        {shown === "check" && pending && (
          <>
            <Head title={`Allow “${pending.device}” to control ${HERE}?`} line="Check that your device shows the same code." />
            <p data-slot="remote-check" className="font-mono text-page-title tracking-widest">
              {checkWords(pending.check)}
            </p>
            <ErrorLine error={act.error} />
            <div className="flex justify-center gap-2">
              <Button variant="secondary" onClick={() => act.run(() => remote("deny").then(load).then(close))}>
                Deny
              </Button>
              <Button onClick={() => act.run(() => remote("allow").then(load).then(() => setStep("connected")))}>Allow</Button>
            </div>
          </>
        )}
        {shown === "connected" && (
          <>
            <CheckCircle aria-hidden className="mx-auto size-icon-lg" />
            <Head title={CONNECTION_WORDS.connected} line="Make the most out of your new connection. You can change these later in Settings." />
            {awakeRow && <SettingsCard className="text-start">{awakeRow}</SettingsCard>}
            <div className="flex justify-center gap-2">
              <Button onClick={close}>{CONNECTION_WORDS.done}</Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** The QR the daemon drew, a fresh one 60 s before it expires, on refresh, and after a reused one; its typed code below. */
function Offer({ status, load, error }: { status: Status; load: () => Promise<unknown>; error: string | null }) {
  const [typed, setTyped] = useState(false);
  const fresh = useSave();
  // Kept while Add stays open: the fresh offer clears the daemon's warning at once.
  const [reused, setReused] = useState(false);
  const asking = useRef(false);
  // When it last asked by itself: at most once per AUTO_MS, whatever the daemon's offers say.
  const renewed = useRef(0);
  const shownOne = useRef(false);
  const renew = () => {
    if (asking.current) return;
    asking.current = true;
    renewed.current = Date.now();
    fresh.run(() => remote("offer").then(load).finally(() => (asking.current = false)));
  };
  const offer = status.offer;
  // Each status tick: none yet, or about to expire; and when the daemon says the shown one was used again.
  useEffect(() => {
    if (status.warning === "reused") setReused(true);
    // A shown offer gone means a phone took it: wait for its check, so the same QR scanned again reads as reused.
    if (offer) shownOne.current = true;
    else if (shownOne.current) [shownOne.current, renewed.current] = [false, Date.now()];
    // No port yet: the gateway is still starting and refuses offers.
    const due = status.port !== null && (!offer || offer.expires - Date.now() < REFRESH_MS || status.warning === "reused");
    if (due && Date.now() - renewed.current > AUTO_MS) renew();
  });
  return (
    <>
      <Head title={`Approve on your device to control ${HERE} remotely`} />
      {reused && <p className="text-label text-warning">This code was already used, so a new one was made. Scan the new one.</p>}
      <div className="flex flex-col items-center gap-2">
        {/* While polls fail the shown offer may be gone (a restart drops it): no QR to scan. */}
        {offer && !error ? (
          // The daemon's SVG as an image, never as markup.
          <img data-slot="remote-qr" alt="Pairing QR code" className="size-48 rounded-settings" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(offer.svg)}`} />
        ) : (
          <div className="size-48" />
        )}
        <Button variant="ghost" size="icon" aria-label="New code" onClick={renew}>
          <Reload aria-hidden />
        </Button>
      </div>
      <ErrorLine error={error ?? fresh.error} />
      {offer?.code &&
        (typed ? (
          <p data-slot="remote-code" className="font-mono text-base tracking-wider select-all">
            {codeWords(offer.code)}
          </p>
        ) : (
          <Button variant="link-blue" size="inline" className="mx-auto" onClick={() => setTyped(true)}>
            {CONNECTION_WORDS.enterCode}
          </Button>
        ))}
    </>
  );
}

function Head({ title, line }: { title: string; line?: string }) {
  return (
    <div className="flex flex-col gap-2">
      <DialogTitle className="px-6 text-lg">{title}</DialogTitle>
      {line && <DialogDescription>{line}</DialogDescription>}
    </div>
  );
}
