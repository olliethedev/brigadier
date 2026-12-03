import { type ReactNode, useEffect, useRef, useState } from "react";

import { Button } from "../components/button";
import { ConfirmDialog } from "../components/confirm-dialog";
import { ProgressLine } from "../components/progress-line";
import { SettingsCard } from "../components/settings-card";
import { SettingsRow } from "../components/settings-row";
import { ArrowUpRight } from "../icons";
import { errorText, run } from "../onboarding/api";
import { SettingsPage, SettingsSection } from "./parts";
import { type Kept, percent, type Setup, SIMULATOR_WORDS as W } from "../../../shared/device";
import { gb } from "../../../shared/storage";

/** `brigadier sim status`, as Rust says it. `helper` is null in a build without the download. */
type Status = { helper: Setup | null; size: number; removable: boolean; xcode: Setup; runtime: Setup; android: Setup; kept: Kept[] };
/** What the page's buttons do; the gallery draws it without them. */
type Acts = { download: () => void; install: (which: "ios" | "android") => void; remove: () => Promise<unknown>; licence: () => Promise<string> };

// Read again this often when settled, and this often while something downloads or installs.
const STATUS_MS = 2000;
const GOING_MS = 500;

/** Settings › Simulators, read from Rust every 2 s (0.5 s while something runs); a click shows as going at once. */
export function SimulatorsPage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const going = useRef(false);
  const load = () =>
    run(["sim", "status"]).then(
      (reply) => {
        const next = reply as Status;
        going.current = [next.helper, next.runtime, next.android].some((each) => each?.kind === "going");
        setStatus(next);
        setError(null);
      },
      (cause: unknown) => setError(errorText(cause)),
    );
  useEffect(() => {
    let timer = 0;
    let gone = false;
    const tick = () =>
      void load().finally(() => {
        if (!gone) timer = window.setTimeout(tick, going.current ? GOING_MS : STATUS_MS);
      });
    tick();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, []);
  const show = (key: "helper" | "runtime" | "android") => setStatus((last) => last && { ...last, [key]: { kind: "going", done: 0, size: 1 } });
  const fail = (cause: unknown) => setError(errorText(cause));
  const acts: Acts = {
    download: () => (show("helper"), void run(["sim", "download"]).then(load, fail)),
    install: (which) => (show(which === "ios" ? "runtime" : "android"), void run(["sim", "install", which, ...(which === "android" ? ["--accept-licence"] : [])]).then(load, fail)),
    remove: () => run(["sim", "remove"]).then(load, fail),
    licence: () => run(["sim", "licence"]).then((reply) => (reply as { text: string }).text),
  };
  if (!status) return <SettingsPage title={W.title} description={error ?? W.description}>{null}</SettingsPage>;
  // With no download in this build, the row is there only for Remove of Brigadier's Android tool.
  const helper: Setup | null = status.helper?.kind === "ready" ? { kind: "ready", line: W.helperReady(status.size) } : (status.helper ?? (status.removable ? { kind: "ready", line: W.androidTools } : null));
  return <SimulatorsView helper={helper} size={status.size} kept={W.kept(status.kept, gb)} xcode={status.xcode} runtime={status.runtime} android={status.android} error={error} acts={acts} />;
}

/**
 * Settings › Simulators: the download with its size and Remove, and per platform what's missing with one Install each
 * and its progress. Nothing installs without that click; Android's shows Google's licence first.
 */
export function SimulatorsView({
  helper,
  size,
  kept,
  xcode,
  runtime,
  android,
  removing = false,
  error,
  acts,
}: {
  helper: Setup | null;
  size: number;
  /** What Remove leaves, with its size and where it is. */
  kept: string;
  xcode: Setup;
  runtime: Setup;
  android: Setup;
  removing?: boolean;
  error?: string | null;
  acts?: Acts;
}) {
  const [asking, setAsking] = useState(removing);
  const [busy, setBusy] = useState(false);
  // Android's Install: Google's licence, read when asked, then accepted or not.
  const [licence, setLicence] = useState<{ text?: string; error?: string } | null>(null);
  const readLicence = () => {
    setLicence({});
    acts?.licence().then(
      (text) => setLicence({ text }),
      (cause: unknown) => setLicence({ error: errorText(cause) }),
    );
  };
  const remove = () => {
    setBusy(true);
    void (acts?.remove() ?? Promise.resolve()).finally(() => (setBusy(false), setAsking(false)));
  };
  return (
    <SettingsPage title={W.title} description={error ?? W.description}>
      {helper && (
        <SettingsSection title={W.download}>
          <SettingsCard>
            <SetupRow label={W.helper} setup={helper} absent={W.helperAbsent(size)} action={W.download} going={W.downloading} onClick={acts?.download}>
              <Button variant="soft-destructive" size="sm" onClick={() => setAsking(true)}>
                {W.remove}…
              </Button>
              <ConfirmDialog open={asking} onOpenChange={setAsking} title={W.removeTitle} description={W.removeBody(kept)} confirm={W.remove} destructive busy={busy} onConfirm={remove} />
            </SetupRow>
          </SettingsCard>
        </SettingsSection>
      )}
      {window.brigadier?.platform !== "linux" && window.brigadier?.platform !== "win32" && (
        <SettingsSection title="iOS">
          <SettingsCard>
            <SetupRow
              label={W.xcode}
              setup={xcode}
              absent={W.xcodeAbsent}
              action={
                <>
                  {W.installXcode}
                  <ArrowUpRight aria-hidden />
                </>
              }
              href={W.appStore}
            />
            <SetupRow label={W.runtime} setup={xcode.kind === "ready" ? runtime : { kind: "absent" }} absent={W.runtimeAbsent} action={W.install} off={xcode.kind !== "ready"} onClick={() => acts?.install("ios")} />
          </SettingsCard>
        </SettingsSection>
      )}
      <SettingsSection title="Android">
        <SettingsCard>
          <SetupRow label={W.androidSdk} setup={android} absent={W.androidAbsent} action={W.androidInstall} onClick={readLicence} />
          <ConfirmDialog
            open={licence !== null}
            onOpenChange={(open) => !open && setLicence(null)}
            title={W.licenceTitle}
            description={licence?.error ?? W.licenceLine}
            confirm={W.licenceAccept}
            disabled={!licence?.text}
            onConfirm={() => (setLicence(null), acts?.install("android"))}
          >
            <pre className="max-h-80 overflow-auto font-mono text-xs whitespace-pre-wrap break-words text-muted-foreground">{licence?.text ?? (licence?.error ? "" : W.licenceLoading)}</pre>
          </ConfirmDialog>
        </SettingsCard>
      </SettingsSection>
    </SettingsPage>
  );
}

/** One download or install: its words and one button (or link), its bar while it runs, its error and Try again, or what's there. */
function SetupRow({
  label,
  setup,
  absent,
  action,
  off,
  going,
  onClick,
  href,
  children,
}: {
  label: string;
  setup: Setup;
  absent: string;
  action: ReactNode;
  off?: boolean;
  /** The bar's words, "Installing <label>…" unless given. */
  going?: string;
  onClick?: () => void;
  /** A page the button opens instead. */
  href?: string;
  /** What a ready row offers. */
  children?: ReactNode;
}) {
  const link = href ? { nativeButton: false, render: <a href={href} target="_blank" rel="noreferrer" /> } : {};
  return (
    <SettingsRow
      label={label}
      description={
        setup.kind === "going" ? (
          <ProgressLine title={going ?? W.installing(label)} done={setup.done} total={setup.size} meta={setup.size > 1 ? percent(setup.done, setup.size) : undefined} />
        ) : setup.kind === "ready" ? (
          setup.line
        ) : (
          absent
        )
      }
      error={setup.kind === "failed" ? setup.reason : null}
    >
      {setup.kind === "ready" ? children : setup.kind === "going" ? null : (
        <Button variant={setup.kind === "failed" ? "soft" : "default"} size="sm" disabled={off} onClick={onClick} {...link}>
          {setup.kind === "failed" ? W.tryAgain : action}
        </Button>
      )}
    </SettingsRow>
  );
}
