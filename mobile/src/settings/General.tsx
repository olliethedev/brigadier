// Settings › General and Configuration, as the desktop's settings/general.tsx and configuration.tsx draw them, cut to
// what means something away from the Mac (and Git's message writer, Computer use, and where Browser's links open): Follow-up behaviour, the notifications Brigadier sends, Keep awake and the
// lid; the default level, workers at once and the agents' own memory. Not here: Chat layout (the Mac's window), macOS's
// own notification settings, the tour, and the version.
import { useEffect, useState, useSyncExternalStore } from "react";
import { FULL_ACCESS_WORDS, LEVEL_WORDS } from "../../../app/shared/session/composer";
import { asGroups, type ModelGroup } from "../../../app/shared/session/model";
import { refusal } from "../powers/powers";
import { BROWSER_ROWS, COMPUTER_USE_ROWS, CONFIGURATION_LINE, CONFIGURATION_WORDS, FOLLOW_UPS, GENERAL_WORDS, GIT_ROWS, LINK_TARGETS, KEEP_AWAKE, type LidState, lidHint, NOTIFY_FINISHED, type Settings, WORKER_COUNTS } from "../../../app/shared/settings";
import { forMac } from "../compose/state";
import { Choice, Page, Row, Section, Toggle, useChanges } from "./parts";
import { change, kept, settings } from "./state";
import { isMac } from "../pair/pair";
import { macWord } from "../../../app/shared/files";

const SOUND = { label: "Play a sound", description: "macOS's notification sound with each notification" };
const onOff = (on: boolean) => (on ? "On" : "Off");
const labelOf = (options: readonly { value: string; label: string }[], value: string) => options.find((each) => each.value === value)?.label ?? value;

/** The Mac's settings, read when a page opens; null till then. */
function useSettings() {
  const { run } = forMac();
  useEffect(() => void run(["settings"]).then(kept), []);
  return useSyncExternalStore(settings.subscribe, settings.get);
}

/** One key's change, as `settings KEY VALUE` takes it: its words, its row's key. */
function useSet() {
  const changes = useChanges();
  const set = <K extends keyof Settings>(key: K, what: string, value: string, shown: string, body?: string) =>
    changes.ask(key, change(what, shown, ["settings", key, value], body), kept);
  return { ...changes, set };
}

export function General() {
  const now = useSettings();
  const { run } = forMac();
  const { ask, set, failed, sheet } = useSet();
  const [lid, setLid] = useState<LidState | undefined>(undefined);
  useEffect(() => void run(["awake", "lid"]).then((reply) => reply.ok && setLid(reply.lid)), [now?.awake, now?.awake_lid]);
  if (!now) return <Page title="General" line={`Reading your ${macWord(isMac())}'s settings…`}>{null}</Page>;
  const W = GENERAL_WORDS;
  return (
    <Page title="General">
      <Section title="Composer">
        <Row label={W.followUp.label} line={`${W.followUp.description}; holding Send does the other for one message`} error={failed.follow_up}>
          <Choice label={W.followUp.label} value={now.follow_up} options={FOLLOW_UPS} onChange={(v) => set("follow_up", W.followUp.label, v, labelOf(FOLLOW_UPS, v))} />
        </Row>
      </Section>
      <Section title="Notifications">
        <Row label={W.notifyFinished.label} line={W.notifyFinished.description} error={failed.notify_finished}>
          <Choice label={W.notifyFinished.label} value={now.notify_finished} options={NOTIFY_FINISHED} onChange={(v) => set("notify_finished", W.notifyFinished.label, v, labelOf(NOTIFY_FINISHED, v))} />
        </Row>
        <Row label={W.needsYou.label} line={W.needsYou.description} error={failed.notify_needs_you}>
          <Toggle label={W.needsYou.label} on={now.notify_needs_you} onChange={(on) => set("notify_needs_you", W.needsYou.label, String(on), onOff(on))} />
        </Row>
        <Row label={SOUND.label} line={SOUND.description} error={failed.sound}>
          <Toggle label={SOUND.label} on={now.sound} onChange={(on) => set("sound", SOUND.label, String(on), onOff(on))} />
        </Row>
      </Section>
      <Section title="Power">
        <Row label={W.keepAwake.label} line={W.keepAwake.description} error={failed.awake}>
          <Choice label={W.keepAwake.label} value={now.awake} options={KEEP_AWAKE} onChange={(v) => ask("awake", change(W.keepAwake.label, labelOf(KEEP_AWAKE, v), ["awake", v]), (reply) => settings.set({ ...now, awake: reply.awake }))} />
        </Row>
        {lid !== undefined && lid !== "unsupported" && (
          // Its first time on asks for the Mac's administrator password, there: so it's set up on the Mac.
          <Row label={W.lidClosed.label} line={lid === "setup" ? `Turn it on on your ${macWord(isMac())} first: it asks for your administrator password there once` : lidHint(now, { state: lid })} error={failed.awake_lid}>
            {lid !== "setup" && <Toggle label={W.lidClosed.label} on={now.awake_lid} onChange={(on) => set("awake_lid", W.lidClosed.label, String(on), onOff(on))} />}
          </Row>
        )}
      </Section>
      {sheet}
    </Page>
  );
}

export function Configuration() {
  const now = useSettings();
  const { set, failed, sheet } = useSet();
  if (!now) return <Page title="Configuration" line={`Reading your ${macWord(isMac())}'s settings…`}>{null}</Page>;
  const W = CONFIGURATION_WORDS;
  const levels = LEVEL_WORDS.map((each) => ({ value: each.level, label: each.label, hint: each.detail }));
  return (
    <Page title="Configuration" line={CONFIGURATION_LINE}>
      <Section>
        <Row label={W.permission.label} line={W.permission.description} error={failed.default_level}>
          {/* Full access says what it reaches first, as the desktop's picker does. */}
          <Choice label={W.permission.label} value={now.default_level} options={levels} onChange={(v) => set("default_level", W.permission.label, v, labelOf(levels, v), v === "full" ? FULL_ACCESS_WORDS.body : undefined)} />
        </Row>
      </Section>
      <Section title={W.workers.section}>
        <Row label={W.workers.label} line={W.workers.description} error={failed.workers}>
          <Choice label={W.workers.label} value={now.workers} options={WORKER_COUNTS} onChange={(v) => set("workers", W.workers.label, v, v)} />
        </Row>
      </Section>
      <Section title={W.memory.section}>
        <Row label={W.memory.label} line={W.memory.description} error={failed.memory}>
          <Toggle label={W.memory.label} on={now.memory} onChange={(on) => set("memory", W.memory.label, String(on), onOff(on))} />
        </Row>
      </Section>
      {sheet}
    </Page>
  );
}

/** Git: the model that writes a pull request's and a commit's words left empty, from every agent's models [D1224]. */
export function Git() {
  const { run } = forMac();
  const [writer, setWriter] = useState<{ backend: string; model: string } | null | undefined>(undefined);
  const [groups, setGroups] = useState<ModelGroup[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { ask, failed, sheet } = useChanges();
  useEffect(() => {
    void run(["profile"]).then((reply) => (reply.ok ? setWriter(reply.git_writer ?? null) : setError(refusal(reply))));
    void run(["models"]).then((reply) => reply.ok && setGroups(asGroups(reply.groups)));
  }, []);
  const models = (groups ?? []).filter((group) => !group.unavailable).flatMap((group) => group.models.map((model) => ({ value: `${group.provider}/${model.id}`, label: `${model.name} · ${group.short ?? group.label}` })));
  const value = writer ? `${writer.backend}/${writer.model}` : "";
  return (
    <Page title="Git" line={error ?? undefined}>
      <Section title="Writing">
        <Row label={GIT_ROWS.writer.label} line={GIT_ROWS.writer.description} error={failed.writer}>
          {writer !== undefined && groups ? (
            <Choice
              label={GIT_ROWS.writer.label}
              value={value}
              options={models.some((each) => each.value === value) ? models : [{ value, label: writer?.model ?? "No models yet" }, ...models]}
              onChange={(key) => {
                const at = key.indexOf("/");
                const next = { backend: key.slice(0, at), model: key.slice(at + 1) };
                ask("writer", change(GIT_ROWS.writer.label, models.find((each) => each.value === key)?.label ?? key, ["profile", "--git-writer", JSON.stringify(next)]), (reply) => setWriter(reply.git_writer ?? next));
              }}
            />
          ) : null}
        </Row>
      </Section>
      {sheet}
    </Page>
  );
}

/** Computer use: on or off (macOS asks its permissions on the Mac, and only there), the cursor and web pages, and
 * how its permissions stand. Not here: granting them, System Settings, and the screen test (all the Mac's). */
export function ComputerUse() {
  const now = useSettings();
  const { run } = forMac();
  const { ask, set, failed, sheet } = useSet();
  const [status, setStatus] = useState<{ on: boolean; accessibility: string; screenRecording: string } | null>(null);
  const read = () => void run(["computer", "status"]).then((reply) => reply.ok !== false && setStatus(reply as never));
  useEffect(read, []);
  if (!now || !status) return <Page title="Computer use" line={`Reading your ${macWord(isMac())}'s settings…`}>{null}</Page>;
  const W = COMPUTER_USE_ROWS;
  const state = (s: string) => (s === "granted" ? "Granted" : s === "notGranted" ? "Not granted: grant it on your Mac" : "Unknown");
  return (
    <Page title="Computer use">
      <Section title={W.enable.section}>
        <Row label={W.enable.label} line={W.enable.description} error={failed.computer}>
          <Toggle label={W.enable.label} on={status.on} onChange={(on) => ask("computer", change(W.enable.label, on ? "On" : "Off", ["computer", on ? "on" : "off"], on ? "macOS asks for its permissions on your Mac, where you answer." : undefined), read)} />
        </Row>
        <Row label={W.cursor.label} line={W.cursor.description} error={failed.computer_cursor}>
          <Toggle label={W.cursor.label} on={now.computer_cursor} onChange={(on) => set("computer_cursor", W.cursor.label, String(on), on ? "On" : "Off")} />
        </Row>
        <Row label={W.web.label} line={W.web.description} error={failed.computer_web}>
          <Toggle label={W.web.label} on={now.computer_web} onChange={(on) => set("computer_web", W.web.label, String(on), on ? "On" : "Off")} />
        </Row>
      </Section>
      <Section title={W.accessibility.section}>
        <Row label={W.accessibility.label} line={`${W.accessibility.description} · ${state(status.accessibility)}`} />
        <Row label={W.screenRecording.label} line={`${W.screenRecording.description} · ${state(status.screenRecording)}`} />
      </Section>
      {sheet}
    </Page>
  );
}

/** Browser: where web links and local dev URLs open. Not here: its profiles and browsing data (the Mac's browser's). */
export function Browser() {
  const now = useSettings();
  const { set, failed, sheet } = useSet();
  if (!now) return <Page title="Browser" line={`Reading your ${macWord(isMac())}'s settings…`}>{null}</Page>;
  const row = (key: "web_links_in" | "local_links_in", words: { label: string; description: string }) => (
    <Row label={words.label} line={words.description} error={failed[key]}>
      <Choice label={words.label} value={now[key]} options={LINK_TARGETS} onChange={(v) => set(key, words.label, v, labelOf(LINK_TARGETS, v))} />
    </Row>
  );
  return (
    <Page title="Browser">
      <Section title={BROWSER_ROWS.webLinks.section}>
        {row("web_links_in", BROWSER_ROWS.webLinks)}
        {row("local_links_in", BROWSER_ROWS.localLinks)}
      </Section>
      {sheet}
    </Page>
  );
}
