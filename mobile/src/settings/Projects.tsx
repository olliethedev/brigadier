// Project settings mirror the desktop; computer paths are chosen in This computer under the Paths power.
import { useEffect, useState, useSyncExternalStore } from "react";
import { Alert, Pressable } from "react-native";
import { githubWords, PROJECT_WORDS } from "../../../app/shared/projects";
import { DialogButton } from "../Button";
import { forMac } from "../compose/state";
import { lists } from "../mac/mac";
import { Chevron, Choice, Page, Row, Section, st, Toggle, TextSetting, useChanges } from "./parts";
import { Folders } from "../lists/Folders";
import { change } from "./state";
import type { Go } from "./Settings";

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
          <Pressable key={project.id} accessibilityRole="button" onPress={() => go({ page: "project", id: project.id })} style={({ pressed }) => pressed && st.pressed}>
            <Row label={project.name} line={project.folder}>
              <Chevron />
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
  const [pickPath, setPickPath] = useState<"folder" | "icon" | "include" | "setup" | "background" | null>(null);
  const [profiles, setProfiles] = useState<{id: string; name: string}[]>([]);
  useEffect(() => void run(["browser", "-", "profiles", "list"]).then((r) => r.ok && setProfiles(r.profiles ?? [])), []);
  // Which of gh's logins can see its repositories, as the desktop's asks on open.
  useEffect(() => void run(["projects", "accounts", id]), [id]);
  if (!project) return <Page title="Project" line={`It's no longer on your computer.`}>{null}</Page>;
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
      <Section title="Appearance">
        <Row label="Icon colour" error={failed.icon}><Choice label="Icon colour" value={project.icon?.startsWith("tag:") ? project.icon : ""} options={[{value: "", label: "Automatic"}, ...["Coral", "Mint", "Sunflower", "Violet", "Sky", "Tangerine", "Lime", "Pink", "Periwinkle", "Rose"].map((label, at) => ({value: `tag:${at}`, label}))]} onChange={(v) => set("icon", "Icon colour", "--icon", v)} /></Row>
        <TextSetting label="Emoji icon" value={project.icon?.startsWith("emoji:") ? project.icon.slice(6) : ""} error={failed.icon} onSave={(v) => set("icon", "Emoji icon", "--icon", v ? `emoji:${v}` : "")} />
        <Row label="Image from this computer"><DialogButton title="Choose" size="sm" onPress={() => setPickPath("icon")} /></Row>
      </Section>
      <Section title="Files on this computer">
        <Row label="Project folder" line={project.folder} error={failed.folder}><DialogButton title="Choose" size="sm" onPress={() => setPickPath("folder")} /></Row>
        <TextSetting label="Secret files" line="One path relative to the project per line; copied into new worktrees" multiline value={project.include?.join("\n") ?? ""} error={failed.include} onSave={(v) => set("include", "Secret files", "--include", v)} />
        <Row label="Add a secret file"><DialogButton title="Choose" size="sm" onPress={() => setPickPath("include")} /></Row>
        <TextSetting label="Setup script" multiline value={project.setup ?? ""} error={failed.setup} onSave={(v) => set("setup", "Setup script", "--setup", v)} />
        <Row label="Setup script file"><DialogButton title="Choose" size="sm" onPress={() => setPickPath("setup")} /></Row>
        <TextSetting label="Background script" multiline value={project.background ?? ""} error={failed.background} onSave={(v) => set("background", "Background script", "--background", v)} />
        <Row label="Background script file"><DialogButton title="Choose" size="sm" onPress={() => setPickPath("background")} /></Row>
        <TextSetting label="Setup minutes" value={String(project.setup_minutes ?? 15)} error={failed.setup_minutes} onSave={(v) => set("setup_minutes", "Setup minutes", "--setup-minutes", v)} />
      </Section>
      <Section title="Browser"><Row label="Browser profile" error={failed.browser_profile}><Choice label="Browser profile" value={project.browser_profile ?? ""} options={[{value: "", label: "Default"}, ...profiles.map((p) => ({value: p.id, label: p.name}))]} onChange={(v) => set("browser_profile", "Browser profile", "--browser-profile", v)} /></Row></Section>
      {pickPath ? <Folders title="This computer" initial={pickPath === "icon" ? "~" : project.folder} files={pickPath !== "folder"} onClose={() => setPickPath(null)} onPick={(path) => {
        const kind = pickPath; setPickPath(null);
        if (kind === "include") {
          const root = `${project.folder.replace(/\/$/, "")}/`;
          if (!path.startsWith(root)) return Alert.alert("Choose a file inside this project.");
          set(kind, "Secret files", "--include", [...(project.include ?? []), path.slice(root.length)].join("\n"));
        } else set(kind, kind === "icon" ? "Icon" : kind, `--${kind}`, kind === "icon" ? `image:${path}` : kind === "setup" || kind === "background" ? "'" + path.replace(/'/g, "'\\''") + "'" : path);
      }} /> : null}
      {sheet}
    </Page>
  );
}
