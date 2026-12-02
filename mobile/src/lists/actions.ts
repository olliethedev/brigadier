// A session row's and a project row's own actions, held in the list, as the desktop's menus by projects word them
// (sidebar/menu.tsx, project-row.tsx, sessions/archive.tsx, sessions/archived.tsx), which pin no session there [D808]:
// a session's Rename, Fork, Label, Copy, Project settings, Archive and Delete (an archived one's Restore and Delete); a
// project's New chat, Settings, Pin, Rename, Archive chats and Remove [D28]. Not here: Reveal in Finder, a Mac's own.
// Delete removes a worktree, so it is confirmed, then signed (remote/rows.rs); Remove too.
import * as Clipboard from "expo-clipboard";
import { ActionSheetIOS, Alert } from "react-native";
import type { Project, Row } from "../../../app/shared/rows";
import { archiveAsk, closed, deleteFailed, type Lost, sessionActions, unchecked } from "../../../app/shared/session/actions";
import { failure } from "../../../app/shared/session/run";
import { store } from "../../../app/shared/store";
import { plural } from "../../../app/shared/words";
import { signed } from "../act/act";
import { forMac } from "../compose/state";
import { refusal } from "../powers/powers";
import { focus, linkOf, macNow, onClosed } from "../link";
import { computers, showProject } from "../mac/mac";

/** A change the computer refused, put back, with why: a few seconds over the list, as Archive's Undo [D98]. */
export const noted = store<string | null>(null);
let noteTimer: ReturnType<typeof setTimeout> | undefined;
const say = (words: string) => {
  clearTimeout(noteTimer);
  noted.set(words);
  noteTimer = setTimeout(() => noted.set(null), 5000);
};

const byMac = new Map<string, ReturnType<typeof sessionActions>>();
/**
 * What acts for a row of Mac `mac` (the Mac its list came from): that Mac's runner and queue while it is the one
 * connected, else null. Every step goes through it, so nothing is sent, asked or signed for a row on another Mac; and
 * its runner refuses by itself once another Mac is connected (`forMac`).
 */
function onMac(mac: string) {
  if (!mac || macNow() !== mac) return null;
  return { run: forMac(mac).run, actions: actionsOf(mac) };
}
/** Computer `mac`'s queue, which runs on its own link whichever computer is in front [phone-polish D25]. */
export function actionsOf(mac: string) {
  if (!byMac.has(mac)) byMac.set(mac, sessionActions(forMac(mac).run, say));
  return byMac.get(mac)!;
}

/** Delete's confirm, over the list: the Mac its row came from, the row, and the workers Rust's check says it stops. */
export const deleting = store<{ mac: string; rows: Row[]; running: number } | null>(null);
// Any Mac's stream ending (a switch, a sign-out) takes the confirm with it: it is never shown or signed for another.
onClosed(() => deleting.set(null));

/** One action of a held row: run on a pick, or a submenu (`sub`); `cut` draws a line over it; `on`, a ticked one's tick. */
/** `icon`: the desktop menu's own icon (src/desk.tsx), none where the desktop has none. */
export type Choice = { label: string; icon?: string; run: () => void; sub?: Choice[]; cut?: boolean; destructive?: boolean; on?: boolean };

/** Rust's rows carry their labels' names [D3101]; a label lives while some session has it, so all in use are offered. */
type Labeled = Row & { labels?: string[] };
const labelsInUse = (mac: string) => [...new Set(((computers.get()[mac]?.rows ?? []) as Labeled[]).flatMap((each) => each.labels ?? []))].sort((a, b) => a.localeCompare(b));
/** A row or project of another connected computer puts it in front first: what is run or signed goes there [phone-polish D25]. */
const front = (mac: string) => mac && linkOf(mac).streamNow() >= 0 && focus(mac);

/** What a row's menu opens beyond itself: its thread's Fork, its project's settings. */
export type Opens = { fork: () => void; projectSettings: () => void };

/** A held row's actions, in the desktop's menu's order, Delete last; `mac`, the Mac its list came from. */
export function rowChoices(row: Row, mac: string, opens?: Opens): Choice[] {
  const act = (f: (m: NonNullable<ReturnType<typeof onMac>>) => void) => () => {
    front(mac);
    const m = onMac(mac);
    if (m) f(m);
  };
  const copy = [
    { label: "ID", run: () => void Clipboard.setStringAsync(row.id) },
    ...(row.folder ? [{ label: "Absolute path", run: () => void Clipboard.setStringAsync(row.folder!) }] : []),
  ];
  const mine = (row as Labeled).labels ?? [];
  const label = [
    ...[...new Set([...labelsInUse(mac), ...mine])].map((name) => ({ label: name, on: mine.includes(name), run: act(({ actions }) => actions.label(row, name, !mine.includes(name))) })),
    { label: "New label…", run: act(() => newLabel(row, mac)), cut: true },
  ];
  return [
    // Pin is available in both phone list views [D66].
    ...(!closed(row) ? [{ label: row.pinned ? "Unpin" : "Pin", icon: row.pinned ? "Unpin" : "Pin", run: act(({ actions }) => actions.pin(row, !row.pinned)) }] : []),
    ...(!closed(row) && (row.reset?.held === "unbegun" || row.reset?.held === "unconfirmed") ? [{label: "Try starting again", icon: "Reload", run: act(() => void signed(["recover", row.id]).then((r) => r.ok || Alert.alert(failure(r))))}] : []),
    ...(closed(row) ? [] : [
      { label: "Rename", icon: "Pencil", run: act(() => rename(row, mac)) },
      ...(opens ? [{ label: "Fork", icon: "BranchAlt", run: act(() => opens.fork()) }] : []),
    ]),
    { label: "Label", icon: "Tag", run: () => {}, sub: label },
    { label: "Copy", icon: "Copy", run: () => {}, sub: copy, cut: true },
    ...(opens && row.project ? [{ label: "Project settings", icon: "Settings", run: act(() => opens.projectSettings()) }] : []),
    ...(closed(row) ? [] : [{ label: "Archive", icon: "Archive", run: act(() => void archive(row, mac)), cut: true }]),
    ...(row.archived ? [{ label: "Restore", icon: "Unarchive", run: act(({ actions }) => actions.restore(row)), cut: true }] : []),
    { label: "Delete", icon: "Trash", run: act(() => void askDelete([row], mac)), destructive: true },
  ];
}

/** A held project's actions, the desktop's project menu: its chats are `chats`, its New chat and Settings `open`. */
export function projectChoices(project: Project, chats: Row[], mac: string, open: { chat: () => void; settings: () => void }): Choice[] {
  // Shown at once, signed silently; refused, it's put back with why [D98, D40].
  const sign = (args: string[], to: Partial<Project>) => () => {
    front(mac);
    const undo = showProject(mac, project.id, to);
    void signed(args).then((reply) => reply.ok || (undo(), say(refusal(reply))));
  };
  return [
    { label: "New chat", icon: "ComposeEditSquare", run: open.chat },
    { label: "Settings", icon: "Settings", run: () => (front(mac), open.settings()), cut: true },
    { label: project.pinned ? "Unpin" : "Pin", icon: project.pinned ? "Unpin" : "Pin", run: sign(["projects", "pin", project.id, ...(project.pinned ? ["--off"] : [])], { pinned: project.pinned ? null : Date.now() }) },
    {
      label: "Rename",
      icon: "Pencil",
      run: () =>
        Alert.prompt("Rename project", undefined, [{ text: "Cancel", style: "cancel" }, { text: "Rename", onPress: (value) => {
          const name = (value ?? "").trim();
          if (!name) return Alert.alert("Name can't be empty.");
          if (name !== project.name) sign(["projects", "set", project.id, "--name", name], { name })();
        } }], "plain-text", project.name),
    },
    ...(chats.length ? [{ label: "Archive chats", icon: "Archive", run: () => void archiveAll(project, chats, mac), cut: true }] : []),
    { label: "Remove…", icon: "X", run: () => void askRemove(project, mac), cut: !chats.length, destructive: true },
  ];
}

/** Remove project, as the desktop's dialog (projects/remove.tsx): Rust's preview says what goes, then it's signed [D172, D28]. */
export async function askRemove(project: Project, mac: string) {
  front(mac);
  const m = onMac(mac);
  if (!m) return;
  const check = await m.run(["projects", "remove", project.id, "--check"]);
  if (!onMac(mac)) return;
  if (!check.ok) return Alert.alert(`Couldn't look at what “${project.name}” has`, failure(check));
  const titleOf = (id: string) => computers.get()[mac]?.rows.find((each) => each.id === id)?.title || "New session";
  const working: string[] = check.working ?? [];
  if (working.length) return Alert.alert(`Remove “${project.name}”?`, `${working.map((id) => `“${titleOf(id)}”`).join(", ")} ${working.length === 1 ? "is" : "are"} working. Stop or let ${working.length === 1 ? "it" : "them"} finish first.`);
  const goes = [
    check.sessions?.length && plural(check.sessions.length, "session", "sessions"),
    check.notes && plural(check.notes, "note", "notes"),
    check.worktrees && plural(check.worktrees, "worktree", "worktrees"),
    check.merged && plural(check.merged, "merged branch", "merged branches"),
  ].filter(Boolean);
  const words = [
    `The repository at ${project.folder} stays exactly as it is.`,
    goes.length ? `Only what Brigadier made for it is deleted: ${goes.join(", ")}. This can't be undone.` : "",
    check.branches?.length ? `${plural(check.branches.length, "branch has", "branches have")} work that never landed: kept.` : "",
  ].filter(Boolean).join("\n\n");
  Alert.alert(`Remove “${project.name}”?`, words, [
    { text: "Cancel", style: "cancel" },
    { text: "Remove", style: "destructive", onPress: () => (front(mac), void signed(["projects", "remove", project.id]).then((reply) => {
      if (!reply.ok) return Alert.alert(`Couldn't remove “${project.name}”`, reply.left ? reply.left.join(" · ") : refusal(reply));
      const kept: string[] = reply.kept_branches ?? [];
      if (kept.length) keptBranches(project, mac, kept);
    })) },
  ]);
}

function newLabel(row: Row, mac: string) {
  Alert.prompt("New label", undefined, [{ text: "Cancel", style: "cancel" }, { text: "Add", onPress: (value) => {
    const name = (value ?? "").trim();
    if (name) onMac(mac)?.actions.label(row, name, true);
  } }], "plain-text");
}

/** What a failed delete left behind, said over a held row's actions. */
export const leftWords = (row: Row) => (row.lifecycle?.left ? `Couldn't delete everything: ${row.lifecycle.left[0]}` : undefined);

/** A held row's actions from the bottom, for VoiceOver's Actions (the row's own menu is iOS's context menu). */
export function rowMenu(row: Row, mac: string, opens?: Opens) {
  const choices = rowChoices(row, mac, opens).flatMap((each) => each.sub?.map((sub) => ({ ...sub, label: `${each.label} ${sub.label}${sub.on ? " ✓" : ""}` })) ?? [each]);
  ActionSheetIOS.showActionSheetWithOptions(
    {
      title: row.title || "New session",
      message: leftWords(row),
      options: [...choices.map((each) => each.label), "Cancel"],
      cancelButtonIndex: choices.length,
      destructiveButtonIndex: choices.length - 1,
    },
    (at) => choices[at]?.run(),
  );
}

function rename(row: Row, mac: string) {
  Alert.prompt("Rename session", undefined, [{ text: "Cancel", style: "cancel" }, { text: "Rename", onPress: (value) => void renamed(row, mac, value ?? "") }], "plain-text", row.title);
}

/** Rust's preview names the branch a rename takes, pinned so a changed one refuses, as the desktop's form submits. */
async function renamed(row: Row, mac: string, value: string) {
  const title = value.trim();
  const m = onMac(mac);
  if (!m) return;
  if (!title) return Alert.alert("Title can't be empty.");
  if (title === row.title) return;
  const preview = await m.run(["rename", row.id, title, "--preview"]);
  if (!onMac(mac)) return;
  if (preview.error === "closed") return Alert.alert("Couldn't rename", failure(preview));
  if (!preview.ok) Alert.alert(failure(preview));
  m.actions.rename(row, title, preview.ok ? (preview.branch ?? "-") : undefined);
}

/** Rust's check first: with nothing to say it archives at once, else its confirm says it [D1197]. */
const archive = (row: Row, mac: string) => archiveRows([row], mac);

/** A project's Archive chats: as many rows' archive, the confirm naming the project. */
const archiveAll = (project: Project, rows: Row[], mac: string) => archiveRows(rows, mac, (n) => `Archive ${n === 1 ? "1 chat" : `${n} chats`} in ${project.name}?`);

/** What was just archived, with Undo over the list a few seconds, as the desktop's toast [D198]. */
export const archived = store<{ mac: string; rows: Row[] } | null>(null);
let undoTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Archives `rows` of computer `mac`: Rust's check of each first; with nothing to say all go at once, else one confirm
 * says it (`title`, its own title). Then Undo shows.
 */
export async function archiveRows(rows: Row[], mac: string, title?: (n: number) => string) {
  front(mac);
  const m = onMac(mac);
  if (!m) return;
  const checks = await Promise.all(rows.map((row) => m.run(["archive", row.id, "--check"])));
  if (!onMac(mac)) return;
  const closedNow = checks.find((check) => check.error === "closed");
  if (closedNow) return Alert.alert(unchecked(failure(closedNow)));
  const running = checks.reduce((n, check) => n + (check.running?.length ?? 0), 0);
  const lost = checks.some((check) => check.lost?.length);
  const go = () => {
    rows.forEach((row, at) => onMac(mac)?.actions.archive(row, checks[at]!.named ?? []));
    clearTimeout(undoTimer);
    archived.set({ mac, rows });
    undoTimer = setTimeout(() => archived.set(null), 5000);
  };
  const failed = checks.find((check) => !check.ok);
  if (!failed && running === 0 && !lost) return go();
  const words = archiveAsk(rows, running, lost);
  Alert.alert(title?.(rows.length) ?? words.title, failed ? `${words.description}\n\n${unchecked(failure(failed))}` : words.description, [
    { text: "Cancel", style: "cancel" },
    { text: words.confirm, style: lost ? "destructive" : "default", onPress: go },
  ]);
}

/** Undo: what was just archived comes back. */
export function undoArchive() {
  const was = archived.get();
  archived.set(null);
  if (!was) return;
  front(was.mac);
  const m = onMac(was.mac);
  was.rows.forEach((row) => m?.actions.restore(row));
}

/**
 * Rust's check adds the workers delete stops; the confirm, shown and signed only while `mac` is connected, deletes.
 * Several (Select's Delete): one confirm, then one signed delete each [phone-polish D41].
 */
export async function askDelete(rows: Row[], mac: string) {
  front(mac);
  const m = onMac(mac);
  if (!m) return;
  const checks = await Promise.all(rows.map((row) => m.run(["delete", row.id, "--check"])));
  // A check that came back after a switch asks nothing.
  if (!onMac(mac)) return;
  const failed = checks.findIndex((check) => !check.ok);
  if (failed >= 0) return Alert.alert(deleteFailed(rows[failed]!, checks[failed]!));
  const ids = new Set(rows.map((row) => row.id));
  const running = new Set(checks.flatMap((check) => (check.running ?? []) as string[]).filter((id) => !ids.has(id))).size;
  deleting.set({ mac, rows, running });
}

/** Remove keeps unmerged work first; deleting those branches is a second, explicit choice with Undo. */
function keptBranches(project: Project, mac: string, kept: string[]) {
  const repos = new Map<string, string[]>();
  for (const each of new Set(kept)) {
    const cut = each.lastIndexOf(" ");
    const repo = cut < 0 ? project.folder : `${project.folder}/${each.slice(0, cut)}`;
    repos.set(repo, [...(repos.get(repo) ?? []), each.slice(cut + 1)]);
  }
  Alert.alert(`Removed “${project.name}”`, `Kept branches with work that never landed:\n${kept.join("\n")}`, [{text: "Keep branches", style: "cancel"}, {text: "Delete branches", style: "destructive", onPress: async () => {
    front(mac);
    if (!onMac(mac)) return;
    const gone: {repo: string; branches: Record<string, string>}[] = [];
    const failed: string[] = [];
    for (const [repo, branches] of repos) {
      if (!onMac(mac)) {failed.push("Connection changed"); break;}
      const r = await signed(["projects", "drop-branches", repo, ...branches]);
      if (!r.ok) failed.push(refusal(r));
      else {gone.push({repo, branches: r.branches ?? {}}); failed.push(...(r.failed ?? []));}
    }
    Alert.alert(failed.length ? "Some branches were kept" : "Branches deleted", failed.join("\n") || "You can put them back now.", [{text: "Done", style: "cancel"}, ...(gone.some((g) => Object.keys(g.branches).length) ? [{text: "Undo", onPress: async () => {
      front(mac);
      const missed: string[] = [];
      for (const g of gone) {
        if (!Object.keys(g.branches).length) continue;
        if (!onMac(mac)) {missed.push("Connection changed"); break;}
        const r = await signed(["projects", "put-branches", g.repo, ...Object.entries(g.branches).map(([b, c]) => `${b}=${c}`)]);
        if (!r.ok) missed.push(refusal(r)); else missed.push(...(r.failed ?? []));
      }
      if (missed.length) Alert.alert("Couldn't restore every branch", missed.join("\n"));
    }}] : [])]);
  }}]);
}
