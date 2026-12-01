// A session row's own actions, held in the list, as the desktop's row menu by projects words them (sidebar/menu.tsx,
// sessions/archive.tsx, sessions/archived.tsx), which pins no session there [D808]: Rename, Archive and Delete; an
// archived row's Restore and Delete. Delete removes a worktree, so it is confirmed, then signed (remote/rows.rs).
import { ActionSheetIOS, Alert } from "react-native";
import type { Row } from "../../../app/shared/rows";
import { archiveAsk, closed, deleteFailed, type Lost, sessionActions, unchecked } from "../../../app/shared/session/actions";
import { failure } from "../../../app/shared/session/run";
import { store } from "../../../app/shared/store";
import { forMac } from "../compose/state";
import { focus, linkOf, macNow, onClosed } from "../link";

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
  if (!byMac.has(mac)) byMac.set(mac, sessionActions(forMac(mac).run, (words) => Alert.alert(words)));
  return byMac.get(mac)!;
}

/** Delete's confirm, over the list: the Mac its row came from, the row, and the workers Rust's check says it stops. */
export const deleting = store<{ mac: string; row: Row; running: number } | null>(null);
// Any Mac's stream ending (a switch, a sign-out) takes the confirm with it: it is never shown or signed for another.
onClosed(() => deleting.set(null));

/** A held row's actions, in its menu's order, Delete last; `mac`, the Mac its list came from. */
export function rowChoices(row: Row, mac: string) {
  const act = (f: (m: NonNullable<ReturnType<typeof onMac>>) => void) => () => {
    // A row of another connected computer puts it in front first [phone-polish D25].
    if (mac && linkOf(mac).streamNow() >= 0) focus(mac);
    const m = onMac(mac);
    if (m) f(m);
  };
  return [
    ...(closed(row) ? [] : [
      { label: "Rename", icon: "pencil" as const, run: act(() => rename(row, mac)) },
      { label: "Archive", icon: "archivebox" as const, run: act(() => void archive(row, mac)) },
    ]),
    ...(row.archived ? [{ label: "Restore", icon: "arrow.uturn.backward" as const, run: act(({ actions }) => actions.restore(row)) }] : []),
    { label: "Delete", icon: "trash" as const, run: act(() => void askDelete(row, mac)) },
  ];
}

/** What a failed delete left behind, said over a held row's actions. */
export const leftWords = (row: Row) => (row.lifecycle?.left ? `Couldn't delete everything: ${row.lifecycle.left[0]}` : undefined);

/** A held row's actions from the bottom, for VoiceOver's Actions (the row's own menu is iOS's context menu). */
export function rowMenu(row: Row, mac: string) {
  const choices = rowChoices(row, mac);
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
async function archive(row: Row, mac: string) {
  const m = onMac(mac);
  if (!m) return;
  const check = await m.run(["archive", row.id, "--check"]);
  if (!onMac(mac)) return;
  if (check.error === "closed") return Alert.alert(unchecked(failure(check)));
  const go = (named: string[]) => onMac(mac)?.actions.archive(row, named);
  const running: string[] = check.running ?? [];
  const lost: Lost[] = check.lost ?? [];
  if (check.ok && running.length + lost.length === 0) return go(check.named ?? []);
  const words = archiveAsk([row], running.length, lost.length > 0);
  Alert.alert(words.title, check.ok ? words.description : `${words.description}\n\n${unchecked(failure(check))}`, [
    { text: "Cancel", style: "cancel" },
    { text: words.confirm, style: lost.length > 0 ? "destructive" : "default", onPress: () => go(check.named ?? []) },
  ]);
}

/** Rust's check adds the workers delete stops; the confirm, shown and signed only while `mac` is connected, deletes. */
async function askDelete(row: Row, mac: string) {
  const m = onMac(mac);
  if (!m) return;
  const check = await m.run(["delete", row.id, "--check"]);
  // A check that came back after a switch asks nothing.
  if (!onMac(mac)) return;
  if (!check.ok) return Alert.alert(deleteFailed(row, check));
  const running = ((check.running ?? []) as string[]).filter((id) => id !== row.id).length;
  deleting.set({ mac, row, running });
}
