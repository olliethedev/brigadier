import type { ReactNode } from "react";

import { Button } from "../components/button";
import { cx } from "../components/cx";
import { EmptyState } from "../components/empty-state";
import { ErrorLine } from "../components/error-line";
import { TooltipIconButton } from "../components/icon-button";
import { ProgressLine } from "../components/progress-line";
import { Select } from "../components/select";
import { ArrowLeft, ArrowRotateCw, ArrowUpRight, Download, House, Phone, Spinner } from "../icons";
import { Banner } from "../browser/toolbar-parts";
import { DEVICE_WORDS as W, type Device, type DeviceState, type LogLine, percent } from "../../../shared/device";

/** What the tab's controls do; the gallery passes none. `action` is the one button a state without a screen shows. */
export type DeviceActions = {
  device?: (id: string) => void;
  app?: (id: string) => void;
  button?: (name: "home" | "back" | "rotate") => void;
  continue?: () => void;
  stop?: () => void;
  action?: () => void;
};

/**
 * A Device tab: one iOS Simulator or Android emulator, its screen in a device frame, with rotate, home and back
 * (Android), the device and app pickers, and its logs beside the screen (simulator.md "The tab"). live.tsx puts the
 * helper's frames on a canvas where `screen` is.
 */
export function DeviceTab({
  devices,
  device,
  apps,
  app,
  state,
  screen,
  landscape,
  logs,
  on = {},
}: {
  devices: Device[];
  device: Device;
  apps: { id: string; name: string }[];
  app?: string;
  state: DeviceState;
  /** What the device shows while it runs. */
  screen?: ReactNode;
  landscape?: boolean;
  logs: LogLine[];
  on?: DeviceActions;
}) {
  const live = state.kind === "live" || state.kind === "paused";
  const notice = live ? null : <Notice state={state} action={on.action} />;
  return (
    <div data-pane="device" className="@container flex min-h-0 flex-1 flex-col">
      <div data-slot="device-toolbar" className="flex h-panel-header shrink-0 items-center gap-1.5 border-b border-border px-2">
        <Select
          label={W.device}
          icon={<Phone />}
          value={device.id}
          options={devices.map((each) => ({ value: each.id, label: each.name, hint: each.os }))}
          onChange={(id) => on.device?.(id)}
          align="start"
          className="shrink!"
        />
        <Select
          label={W.app}
          value={app ?? ""}
          placeholder={W.noApp}
          options={apps.map((each) => ({ value: each.id, label: each.name }))}
          onChange={(id) => on.app?.(id)}
          disabled={!live || apps.length === 0}
          align="start"
          className="shrink!"
        />
        <div className="flex-1" />
        {device.platform === "android" && (
          <TooltipIconButton tooltip={W.back} size="icon-md" className="rounded-capsule" disabled={!live} onClick={() => on.button?.("back")}>
            <ArrowLeft />
          </TooltipIconButton>
        )}
        <TooltipIconButton tooltip={W.home} size="icon-md" className="rounded-capsule" disabled={!live} onClick={() => on.button?.("home")}>
          <House />
        </TooltipIconButton>
        <TooltipIconButton tooltip={W.rotate} size="icon-md" className="rounded-capsule" disabled={!live} onClick={() => on.button?.("rotate")}>
          <ArrowRotateCw />
        </TooltipIconButton>
      </div>
      {state.kind === "paused" && (
        <Banner slot="device-paused" text={W.paused(state.driver)}>
          <Button size="sm" onClick={on.continue}>
            {W.continue}
          </Button>
        </Banner>
      )}
      <div className="flex min-h-0 flex-1">
        <div data-slot="device-screen" className={cx("relative flex min-w-0 flex-1 items-center justify-center p-6", state.kind === "live" && state.driver && "pt-14")}>
          {state.kind === "live" && state.driver && (
            // The browser's agent pill, hanging from the pane's top; the owner's first touch is the take-over.
            <div className="brigadier-agent-pill">
              <div role="status" data-slot="browser-agent-pill">
                <span aria-hidden>✳</span>
                <span className="min-w-0 truncate">{W.working(state.driver)}</span>
                <button type="button" data-stop onClick={on.stop}>
                  <span aria-hidden data-square />
                  {W.stop}
                </button>
              </div>
            </div>
          )}
          {/* With no screen yet, what's happening shows inside the frame, so the tab keeps its shape (run D5). */}
          <div
            className={cx(
              "relative flex max-h-full max-w-full overflow-hidden rounded-alert border-4 border-muted bg-surface-under",
              landscape ? "aspect-19/9 w-full" : "aspect-9/19 h-full",
            )}
          >
            {notice ? <div className="m-auto w-full px-5">{notice}</div> : screen}
          </div>
        </div>
        {/* In the narrow right panel the screen takes the width; the logs show in the full tab. */}
        <aside aria-label={W.logs} className="hidden w-80 shrink-0 flex-col border-l border-divider @3xl:flex">
          <div className="flex h-control-lg shrink-0 items-center px-3 text-label font-medium">{W.logs}</div>
          {logs.length === 0 ? (
            <EmptyState title={W.noLogs} className="px-3" />
          ) : (
            <ol className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 font-mono text-code">
              {logs.map((line, at) => (
                <li key={at} className={cx("wrap-break-word", line.error && "text-destructive")}>
                  <span className="text-muted-foreground">{line.at} </span>
                  {line.text}
                </li>
              ))}
            </ol>
          )}
        </aside>
      </div>
    </div>
  );
}

const SpinnerIcon = ({ className }: { className?: string }) => <Spinner className={cx(className, "motion-safe:animate-spin")} />;

/** What the screen shows while there's no screen yet: what's happening, or what's wrong and the one thing to do. */
function Notice({ state, action }: { state: DeviceState; action?: () => void }) {
  if (state.kind === "live" || state.kind === "paused") return null;
  if (state.kind === "booting") return <EmptyState variant="centered" icon={SpinnerIcon} title={W.booting(state.seconds)} />;
  if (state.kind === "starting") return <EmptyState variant="centered" icon={SpinnerIcon} title={W.starting} detail={W.startingLine} />;
  if (state.kind === "downloading") return <ProgressLine title={W.downloading} done={state.done} total={state.size} meta={percent(state.done, state.size)} />;
  if (state.kind === "helperFailed" || state.kind === "downloadFailed") {
    return (
      <div className="flex flex-col items-center gap-3 text-center">
        <p className="text-sm font-medium">{state.kind === "helperFailed" ? W.helperFailed : W.downloadFailed}</p>
        <ErrorLine error={state.reason} wrap />
        <Button variant="soft" size="sm" onClick={action}>
          {state.kind === "helperFailed" ? W.retry : W.tryAgain}
        </Button>
      </div>
    );
  }
  const [icon, title, detail, label] =
    state.kind === "off"
      ? [Phone, W.off, W.offLine, W.boot]
      : state.kind === "notDownloaded"
      ? [Download, W.notDownloaded, W.notDownloadedLine(state.size), <><Download aria-hidden />{W.download}</>]
      : state.kind === "missing"
        ? [Phone, W.missing[state.what].title, W.missing[state.what].line, <>{W.missing[state.what].install}{state.what === "xcode" && <ArrowUpRight aria-hidden />}</>]
        : [Phone, W.inUse(state.session), W.inUseLine, W.openSession];
  return (
    // EmptyState's own padding spaces the button.
    <div className="flex flex-col items-center">
      <EmptyState variant="centered" icon={icon} title={title} detail={detail} />
      <Button size="sm" variant={state.kind === "inUse" ? "soft" : "default"} onClick={action}>
        {label}
      </Button>
    </div>
  );
}
