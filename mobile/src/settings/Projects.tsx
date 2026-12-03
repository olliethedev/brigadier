// Project settings mirror the desktop's (projects/settings.tsx) in iOS Settings' look: its name and icon, its folder,
// how its sessions work, secret files, scripts, and Remove last, apart. Computer paths are picked in This computer.
import { useEffect, useState, useSyncExternalStore } from "react";
import { Alert, Pressable, View } from "react-native";
import { baseName } from "../../../app/shared/files";
import { AUTOMATIC_AGENT, githubWords, PROJECT_ICONS, projectDefaultValue, PROJECT_WORDS } from "../../../app/shared/projects";
import { plural } from "../../../app/shared/words";
import { INHERIT_ACCOUNT } from "../../../app/shared/accounts";
import { Plus } from "../../../app/ui/src/icons";
import { CopyButton, DialogButton } from "../Button";
import { forMac } from "../compose/state";
import { Input } from "../kit";
import { macNow } from "../link";
import { useProjectAgents } from "../start/agent";
import { askRemove } from "../lists/actions";
import { Folders } from "../lists/Folders";
import { ProjectBadge } from "../lists/rows";
import { computers, lists, showProject } from "../mac/mac";
import { color, space } from "../theme";
import { Chevron, Choice, Page, Row, Section, shown, st, Toggle, TextSetting, useChanges } from "./parts";
import { change, keepSettings, settings } from "./state";
import type { Go } from "./Settings";

const W = PROJECT_WORDS;
const ICONS = [
  { value: "", label: "Logo or initials" },
  ...PROJECT_ICONS.colours.map((label, at) => ({ value: `tag:${at}`, label })),
  ...PROJECT_ICONS.emoji.map((emoji) => ({ value: `emoji:${emoji}`, label: emoji })),
];

/** A row that opens This computer to pick a path. */
const Pick = ({ label, onPress }: { label: string; onPress: () => void }) => (
  <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => pressed && st.pressed}>
    <Row label={label}><Chevron /></Row>
  </Pressable>
);

/** The Mac's projects, as its sidebar lists them; a tap opens one's settings, Add project adds another. */
export function Projects({ go }: { go: Go }) {
  const { projects } = useSyncExternalStore(lists.subscribe, lists.get);
  const [adding, setAdding] = useState(false);
  const shown = projects.filter((each) => !each.removing).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Page title="Projects">
      <Section>
        {shown.length === 0 ? <Row label="No projects yet" line="Add a folder on your computer, or clone a repository." /> : null}
        {shown.map((project) => (
          <Pressable key={project.id} accessibilityRole="button" onPress={() => go({ page: "project", id: project.id })} style={({ pressed }) => pressed && st.pressed}>
            <Row icon={<ProjectBadge project={project} />} label={project.name} line={project.folder}>
              <Chevron />
            </Row>
          </Pressable>
        ))}
      </Section>
      <DialogButton size="lg" variant="secondary" title="Add project" onPress={() => setAdding(true)} />
      {adding ? <Folders onClose={() => setAdding(false)} /> : null}
    </Page>
  );
}

/** One project's settings; Rust's project row says each as it lands. */
export function Project({ id }: { id: string }) {
  const { run } = forMac();
  const { projects, rows } = useSyncExternalStore(lists.subscribe, lists.get);
  const project = projects.find((each) => each.id === id);
  const { ask, failed, sheet } = useChanges();
  const ready = useSyncExternalStore(lists.subscribe, () => lists.get().ready);
  const agentOptions = useProjectAgents(run, ready);
  const [pickPath, setPickPath] = useState<"folder" | "icon" | "include" | "setup" | "background" | null>(null);
  const [profiles, setProfiles] = useState<{ id: string; name: string }[]>([]);
  const [name, setName] = useState<string | null>(null);
  const [file, setFile] = useState("");
  // With none of its own, a project's branches start with Settings › Git's prefix.
  const inherited = useSyncExternalStore(settings.subscribe, settings.get)?.branch_prefix ?? W.branchPrefix.default;
  useEffect(() => void run(["browser", "-", "profiles", "list"]).then((r) => r.ok && setProfiles(r.profiles ?? [])), []);
  useEffect(() => void run(["settings"]).then(keepSettings(macNow())), []);
  // Which of gh's logins can see its repositories, as the desktop's asks on open.
  useEffect(() => void run(["projects", "accounts", id]), [id]);
  if (!project) return <Page title="Project" line="It's no longer on your computer.">{null}</Page>;
  // Shown at once in the project's own type for it, till Rust's row says [D98].
  const typed = (key: string, value: string) => (key === "trusted" ? value === "true" : key === "include" ? value.split("\n").filter(Boolean) : key === "setup_minutes" ? Number(value) : value);
  // Shown at once, as `shown`; the next list push says either way.
  const show = (key: string, value: unknown) => () => {
    const pk = macNow();
    return shown(pk, `project:${id}:${key}`, () => computers.get()[pk]?.projects.find((each) => each.id === id)?.[key as keyof typeof project], (to) => showProject(pk, id, { [key]: to }), value);
  };
  const set = (key: string, what: string, flag: string, value: string, words = value) => ask(key, change(`${project.name}: ${what}`, words, ["projects", "set", id, flag, value]), undefined, show(key, typed(key, value)));
  const saveName = () => {
    const next = name?.trim();
    setName(null);
    if (next && next !== project.name) set("name", W.name.label, "--name", next);
  };
  const include = project.include ?? [];
  const saveFiles = (next: string[]) => set("include", W.secrets.label, "--include", next.join("\n"), next.join(", ") || "None");
  const addFile = () => {
    const typed = file.trim();
    setFile("");
    if (typed && !include.includes(typed)) saveFiles([...include, typed]);
  };
  // Rust refuses a new folder while the project has sessions (D234 P11): don't lead there.
  const sessions = rows.filter((row) => row.project === id).length;
  const github = project.github;
  const account = project.github_account ?? "";
  const { sees, line } = githubWords(github ?? null, false);
  const logins = github?.logins ?? [];
  const icon = project.icon ?? "";
  const defaultAgent = projectDefaultValue(project);
  const currentDefault = agentOptions.find((each) => each.value === defaultAgent);
  const defaults = [AUTOMATIC_AGENT,
    ...(defaultAgent !== INHERIT_ACCOUNT && !currentDefault ? [{ value: defaultAgent, label: "Agent unavailable" }] : []),
    ...agentOptions.filter((each) => !each.disabled || each === currentDefault),
  ];
  const saveDefault = (value: string) => {
    const pk = macNow();
    const selection = agentOptions.find((each) => each.value === value && !each.disabled);
    if (!selection && value !== INHERIT_ACCOUNT) return;
    ask("default_agent", change(`${project.name}: Default agent`, selection?.label ?? AUTOMATIC_AGENT.label,
      ["projects", "set", id, "--default-agent", selection?.value ?? "null"]), (reply) =>
      showProject(pk, id, { default_agent: reply.project.default_agent, default_account: reply.project.default_account }));
  };
  return (
    <Page title={project.name}>
      <Section aside="What the sidebar calls it, and its icon there.">
        <View style={st.rowBox}>
          <Input bare label={W.name.label} value={name ?? project.name} icon={<ProjectBadge project={project} />} error={failed.name} returnKeyType="done" onChange={setName} onBlur={saveName} onSubmitEditing={saveName} />
        </View>
        <Row label="Icon" error={failed.icon}>
          <Choice label="Icon" value={icon} options={ICONS.some((each) => each.value === icon) ? ICONS : [...ICONS, { value: icon, label: icon.startsWith("image:") ? "Your image" : icon.replace(/^emoji:/, "") }]} onChange={(v) => set("icon", "Icon", "--icon", v, ICONS.find((each) => each.value === v)?.label ?? v)} />
        </Row>
        <Pick label="Use an image from your computer" onPress={() => setPickPath("icon")} />
      </Section>
      <Section title="Folder" aside={sessions ? `It has ${plural(sessions, "session")}, so it can't move.` : "A new folder is asked about trust again."}>
        <Row label={baseName(project.folder) || project.folder} line={project.folder} error={failed.folder}>
          <CopyButton text={project.folder} copied="Path copied" size="code" tint={color.mutedForeground} />
          <DialogButton title="Change" variant="soft" size="sm" disabled={sessions > 0} onPress={() => setPickPath("folder")} />
        </Row>
      </Section>
      <Section title="Sessions">
        <Row label={W.trust.label} line={W.trust.line} error={failed.trusted}>
          <Toggle label={W.trust.label} on={project.trusted === true} onChange={(on) => set("trusted", W.trust.label, "--trusted", String(on), on ? "On" : "Off")} />
        </Row>
        <TextSetting label={W.branchPrefix.label} line={W.branchPrefix.line} value={project.branch_prefix ?? inherited} error={failed.branch_prefix} onSave={(prefix) => set("branch_prefix", W.branchPrefix.label, "--branch-prefix", prefix, prefix || W.branchPrefix.none)} />
        <Row label="Default agent" line="For new chats in this project" error={failed.default_agent}>
          <Choice label="Default agent" value={defaultAgent} options={defaults} disabled={!ready || agentOptions.length === 0} onChange={saveDefault} />
        </Row>
        <Row label={W.browserProfile.label} line={W.browserProfile.line} error={failed.browser_profile}>
          <Choice label={W.browserProfile.label} value={profiles.some((p) => p.id === project.browser_profile) ? project.browser_profile! : ""} options={[{ value: "", label: "Default" }, ...profiles.map((p) => ({ value: p.id, label: p.name }))]} onChange={(v) => set("browser_profile", W.browserProfile.label, "--browser-profile", v, profiles.find((p) => p.id === v)?.name ?? "Default")} />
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
          <Toggle label="Pinned" on={Boolean(project.pinned)} onChange={(on) => ask("pin", change(`${project.name}: pinned`, on ? "On" : "Off", ["projects", "pin", id, ...(on ? [] : ["--off"])]), undefined, show("pinned", on ? Date.now() : null))} />
        </Row>
      </Section>
      <Section title={W.secrets.label} aside={W.secrets.line}>
        {include.map((each, at) => (
          <Row key={each} label={each}>
            <DialogButton title="Remove" variant="secondary-destructive" size="sm" onPress={() => saveFiles(include.filter((_, i) => i !== at))} />
          </Row>
        ))}
        <View style={[st.rowBox, { flexDirection: "row", alignItems: "center", gap: space(3) }]}>
          <Input bare style={{ flex: 1 }} label={W.secrets.add} placeholder={`${W.secrets.add}, such as ${W.secrets.placeholder}`} value={file} icon={<Plus width={18} height={18} color={color.mutedForeground} />} error={failed.include} autoCapitalize="none" autoCorrect={false} returnKeyType="done" onChange={setFile} onSubmitEditing={addFile} />
          {file.trim() ? <DialogButton title="Add" size="sm" onPress={addFile} /> : null}
        </View>
        <Pick label="Choose a file in the project" onPress={() => setPickPath("include")} />
      </Section>
      <Section title="Scripts">
        <TextSetting label={W.setup.label} line={W.setup.line} multiline value={project.setup ?? ""} error={failed.setup} onSave={(v) => set("setup", W.setup.label, "--setup", v)} />
        <Pick label="Use a script file for setup" onPress={() => setPickPath("setup")} />
        <TextSetting label={`${W.minutes.label}, in ${W.minutes.unit}`} line={W.minutes.line} value={String(project.setup_minutes ?? W.minutes.default)} error={failed.setup_minutes} onSave={(v) => set("setup_minutes", W.minutes.label, "--setup-minutes", v.trim(), `${v.trim()} ${W.minutes.unit}`)} />
        <TextSetting label={W.background.label} line={W.background.line} multiline value={project.background ?? ""} error={failed.background} onSave={(v) => set("background", W.background.label, "--background", v)} />
        <Pick label="Use a script file in the background" onPress={() => setPickPath("background")} />
      </Section>
      {/* Apart, last: nothing above it can lose anything [D782]. */}
      <Section>
        <Row label={W.remove.label} line={W.remove.line(project.kind === "folder")}>
          <DialogButton title="Remove…" variant="destructive" size="sm" onPress={() => void askRemove(project, macNow())} />
        </Row>
      </Section>
      {pickPath ? <Folders title="This computer" initial={pickPath === "icon" ? "~" : project.folder} files={pickPath !== "folder"} onClose={() => setPickPath(null)} onPick={(path) => {
        const kind = pickPath;
        setPickPath(null);
        if (kind === "include") {
          const root = `${project.folder.replace(/\/$/, "")}/`;
          if (!path.startsWith(root)) return Alert.alert("Choose a file inside this project.");
          if (!include.includes(path.slice(root.length))) saveFiles([...include, path.slice(root.length)]);
        } else if (kind === "folder") set("folder", "Folder", "--folder", path);
        else if (kind === "icon") set("icon", "Icon", "--icon", `image:${path}`, baseName(path));
        // A script file runs by its path, quoted for the shell.
        else set(kind, kind === "setup" ? W.setup.label : W.background.label, `--${kind}`, `'${path.replace(/'/g, "'\\''")}'`);
      }} /> : null}
      {sheet}
    </Page>
  );
}
