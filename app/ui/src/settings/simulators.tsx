import { type ReactNode, useState } from "react";

import { Button } from "../components/button";
import { ConfirmDialog } from "../components/confirm-dialog";
import { ProgressLine } from "../components/progress-line";
import { SettingsCard } from "../components/settings-card";
import { SettingsRow } from "../components/settings-row";
import { ArrowUpRight } from "../icons";
import { SettingsPage, SettingsSection } from "./parts";
import { percent, type Setup, SIMULATOR_WORDS as W } from "../../../shared/device";

/**
 * Settings › Simulators, drawn on fake data until S.2 reads it from Rust: the download with its size and Remove, and
 * per platform what's missing with one Install each and its progress. Nothing installs without that click.
 */
export function SimulatorsView({
  helper,
  size,
  kept,
  xcode,
  runtime,
  android,
  removing = false,
}: {
  helper: Setup;
  size: number;
  /** What Remove leaves, with its size and where it is. */
  kept: string;
  xcode: Setup;
  runtime: Setup;
  android: Setup;
  removing?: boolean;
}) {
  const [asking, setAsking] = useState(removing);
  return (
    <SettingsPage title={W.title} description={W.description}>
      <SettingsSection title={W.download}>
        <SettingsCard>
          <SetupRow label={W.helper} setup={helper} absent={W.helperAbsent(size)} action={W.download} going={W.downloading}>
            <Button variant="soft-destructive" size="sm" onClick={() => setAsking(true)}>
              {W.remove}…
            </Button>
            <ConfirmDialog open={asking} onOpenChange={setAsking} title={W.removeTitle} description={W.removeBody(kept)} confirm={W.remove} destructive onConfirm={() => setAsking(false)} />
          </SetupRow>
        </SettingsCard>
      </SettingsSection>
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
            />
            <SetupRow label={W.runtime} setup={xcode.kind === "ready" ? runtime : { kind: "absent" }} absent={W.runtimeAbsent} action={W.install} off={xcode.kind !== "ready"} />
          </SettingsCard>
        </SettingsSection>
      )}
      <SettingsSection title="Android">
        <SettingsCard>
          <SetupRow label={W.androidSdk} setup={android} absent={W.androidAbsent} action={W.androidInstall} />
        </SettingsCard>
      </SettingsSection>
    </SettingsPage>
  );
}

/** One download or install: its words and one button, its bar while it runs, its error and Try again, or what's there. */
function SetupRow({
  label,
  setup,
  absent,
  action,
  off,
  going,
  children,
}: {
  label: string;
  setup: Setup;
  absent: string;
  action: ReactNode;
  off?: boolean;
  /** The bar's words, "Installing <label>…" unless given. */
  going?: string;
  /** What a ready row offers. */
  children?: ReactNode;
}) {
  return (
    <SettingsRow
      label={label}
      description={
        setup.kind === "going" ? (
          <ProgressLine title={going ?? W.installing(label)} done={setup.done} total={setup.size} meta={percent(setup.done, setup.size)} />
        ) : setup.kind === "ready" ? (
          setup.line
        ) : (
          absent
        )
      }
      error={setup.kind === "failed" ? setup.reason : null}
    >
      {setup.kind === "ready" ? children : setup.kind === "going" ? null : (
        <Button variant={setup.kind === "failed" ? "soft" : "default"} size="sm" disabled={off}>
          {setup.kind === "failed" ? W.tryAgain : action}
        </Button>
      )}
    </SettingsRow>
  );
}
