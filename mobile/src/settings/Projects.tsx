// A project's settings, as the desktop's projects/settings.tsx: its name, whether its folder is trusted, its branch
// prefix, the GitHub account its pull requests use, and its pin in the sidebar; each change signed. Not here: its
// folder and icon (a Mac path or picture), its browser profile, secret files and setup script (the Mac's editors),
// and Remove (its branches and worktrees go, which the Mac's own flow shows).
import { useEffect, useSyncExternalStore } from "react";
import { Alert, Pressable } from "react-native";
import { githubWords, PROJECT_WORDS } from "../../../app/shared/projects";
import { ChevronRight } from "../../../app/ui/src/icons";
import { DialogButton } from "../Button";
import { forMac } from "../compose/state";
import { lists } from "../mac/mac";
import { Choice, Page, Row, Section, Toggle, useChanges } from "./parts";
import { change } from "./state";
import type { Go } from "./Settings";
import { isMac } from "../pair/pair";
import { macWord } from "../../../app/shared/files";

const W = PROJECT_WORDS;

/** The Mac's projects, as its sidebar lists them; a tap opens one's settings. */
export function Projects({ go }: { go: Go }) {
  const { projects } = useSyncExternalStore(lists.subscribe, lists.get);
  const shown = [...projects].filter((each) => !each.removing).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Page title="Projects">
      <Section>
        {shown.length === 0 ? <Row label="No projects yet" /> : null}
        {shown.map((project) => (
          <Pressable key={project.id} accessibilityRole="button" onPress={() => go({ page: "project", id: project.id })}>
            <Row label={project.name} line={project.folder}>
              <ChevronRight className="size-icon-sm text-faint-foreground" />
            </Row>
          </Pressable>
        ))}
      </Section>
    </Page>
  );
}

/** One project's settings; Rust's project row says each as it lands. */
export function Project({ id }: { id: string }) {
  const { run } = forMac();
  const project = useSyncExternalStore(lists.subscribe, () => lists.get().projects.find((each) => each.id === id));
  const { ask, failed, sheet } = useChanges();
  // Which of gh's logins can see its repositories, as the desktop's asks on open.
  useEffect(() => void run(["projects", "accounts", id]), [id]);
  if (!project) return <Page title="Project" line={`It's no longer on your ${macWord(isMac())}.`}>{null}</Page>;
  const set = (key: string, what: string, flag: string, value: string, shown = value) => ask(key, change(`${project.name}: ${what}`, shown, ["projects", "set", id, flag, value]));
  const prompt = (title: string, now: string, then: (value: string) => void) => Alert.prompt(title, undefined, (value) => value !== undefined && then(value.trim()), "plain-text", now);
  const github = project.github;
  const account = project.github_account ?? "";
  const { sees, line } = githubWords(github ?? null, false);
  const logins = github?.logins ?? [];
  return (
    <Page title={project.name} line={project.folder}>
      <Section>
        <Row label={W.name.label} line={`${W.name.line}: ${project.name}`} error={failed.name}>
          <DialogButton title="Rename" variant="soft" size="sm" onPress={() => prompt(W.name.label, project.name, (name) => name && set("name", W.name.label, "--name", name))} />
        </Row>
        <Row label={W.trust.label} line={W.trust.line} error={failed.trusted}>
          <Toggle label={W.trust.label} on={project.trusted === true} onChange={(on) => set("trusted", W.trust.label, "--trusted", String(on), on ? "On" : "Off")} />
        </Row>
        <Row label={W.branchPrefix.label} line={`${W.branchPrefix.line}: ${(project.branch_prefix ?? W.branchPrefix.default) || W.branchPrefix.none}`} error={failed.branch_prefix}>
          <DialogButton title="Change" variant="soft" size="sm" onPress={() => prompt(W.branchPrefix.label, project.branch_prefix ?? W.branchPrefix.default, (prefix) => set("branch_prefix", W.branchPrefix.label, "--branch-prefix", prefix, prefix || W.branchPrefix.none))} />
        </Row>
        {github?.github || account ? (
          <Row label={W.github.label} line={line} error={failed.github_account}>
            <Choice
              label={W.github.label}
              value={account}
              options={[...(account && !logins.some((each) => each.login === account) ? [{ value: account, label: account, hint: "Not signed in to gh" }] : []), ...logins.map((each) => ({ value: each.login, label: each.login, hint: sees(each.sees) }))]}
              onChange={(login) => set("github_account", W.github.label, "--github-account", login)}
            />
          </Row>
        ) : null}
        <Row label="Pinned" line="Shown first in the sidebar" error={failed.pin}>
          <Toggle label="Pinned" on={Boolean(project.pinned)} onChange={(on) => ask("pin", change(`${project.name}: pinned`, on ? "On" : "Off", ["projects", "pin", id, ...(on ? [] : ["--off"])]))} />
        </Row>
      </Section>
      {sheet}
    </Page>
  );
}
