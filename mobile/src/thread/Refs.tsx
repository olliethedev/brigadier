// A reply's refs, as the desktop's thread/refs.tsx draws them: a word remarkRefs marked is a PR the session's card
// lists, a `/` command its composer lists, another session, or a file or folder Rust's `paths` finds, where the answer
// names it; anything else stays the word [D251]. Phone-only: a command's chip opens nothing (its source is the Mac's); a
// folder opens in Files at it, one outside the checkout in This computer's browser (no Finder here); a file opens read
// only, in the checkout's reader (FileSheet) where the Mac says it reads that same file (`opens`), else, and an image
// anywhere, through the reply's copy (ReplyImages): an image in its viewer, any other file in its sheet [D146].
import { useNavigation } from "@react-navigation/native";
import { createContext, type ReactNode, useContext, useEffect, useState, useSyncExternalStore } from "react";
import { Text } from "react-native";
import { openLink } from "../browser/links";
import { LINE, pathsSeen, refPaths, sawPaths } from "../../../app/shared/markdown";
import { SIDEBAR_WORDS } from "../../../app/shared/words";
import { Chat, File, Folder, PR_LOOK } from "../../../app/ui/src/icons";
import { WorkerGlyph } from "../../../app/ui/src/icons/worker-glyphs";
import { CommandIcon } from "../compose/KindIcons";
import { COMMAND_TONES } from "../compose/KindIcons";
import { listedOf } from "../compose/Menus";
import { canned } from "../compose/state";
import { ask } from "../link";
import { lists, openThread, thread } from "../mac/mac";
import { sheet } from "../sheets/open";
import { color, colorOf } from "../theme";
import { RowIcon } from "./rows/parts";
import { ViewImage } from "./view-image";

/** A `paths` hit as the phone gets it: no Mac path but an outside one's, which only power (e) lets it see (D81). */
type Hit = { path: string; at?: string; folder: boolean; image: boolean; outside?: boolean; opens?: boolean };
const Found = createContext<Record<string, Hit>>({});
/** The phone's `paths` asks, one at a time: the Mac answers a device's second while one runs with `busy`. */
let asking: Promise<unknown> = Promise.resolve();

/** An answer's files and folders, asked of Rust once it's whole, as the desktop's AnswerRefs. */
export function AnswerRefs({ text, done, children }: { text: string; done: boolean; children: ReactNode }) {
  const owner = useSyncExternalStore(thread.subscribe, () => thread.get()?.id);
  const ready = useSyncExternalStore(lists.subscribe, () => lists.get().ready);
  const [found, setFound] = useState(() => pathsSeen<Hit>(owner));
  useEffect(() => {
    const paths = refPaths(text);
    if (!owner || !done || !ready || !paths.length) return;
    let live = true;
    // A sample screen's canned answer, else the Mac's.
    const sample = canned.reply?.(["paths", owner]);
    // Asked again a second on while `busy`: a lookup from before a reconnect still holds this phone's turn.
    const mac = async () => {
      while (live) {
        const reply = await ask({ op: "paths", owner, paths });
        if (reply.error !== "busy") return reply;
        await new Promise((wake) => setTimeout(wake, 1000));
      }
      return null;
    };
    const asked = sample ? Promise.resolve(sample) : asking.then(mac);
    if (!sample) asking = asked.catch(() => {});
    void asked.then((reply) => {
      if (!reply?.ok) return;
      if (!sample) sawPaths(owner, paths, reply.found);
      if (live) setFound(reply.found);
    }, () => {});
    return () => {
      live = false;
    };
  }, [owner, text, done, ready]);
  return <Found.Provider value={found}>{children}</Found.Provider>;
}

/** A file the answer names: the desktop's blue link with a file icon [D113]. */
const FileRef = ({ word, open }: { word: ReactNode; open?: () => void }) => (
  <Text style={{ color: color.chatLink }} accessibilityRole={open ? "link" : undefined} onPress={open}>
    <RowIcon icon={File} tint={color.chatLink} />
    {word}
  </Text>
);

/** `label`: a link's words, where it is one. */
export function RefWord({ word, label, plain }: { word: string; label?: ReactNode; plain: ReactNode }) {
  const owner = useSyncExternalStore(thread.subscribe, () => thread.get()?.id);
  const { rows, projects } = useSyncExternalStore(lists.subscribe, lists.get);
  const listed = useSyncExternalStore(listedOf.subscribe, () => (owner ? listedOf.get().get(owner) : undefined));
  const found = useContext(Found);
  const view = useContext(ViewImage);
  const navigation = useNavigation<{ push: (screen: "thread", params: { id: string; title: string }) => void }>();
  if (!owner) return plain;
  if (/^#\d+$/.test(word)) {
    // A folder chat's bare number names no repository.
    const row = rows.find((each) => each.id === owner);
    const folder = projects.find((project) => project.id === row?.project)?.kind === "folder";
    const hits = folder ? [] : (row?.prs?.prs.filter((pr) => pr.number === Number(word.slice(1))) ?? []);
    const pr = hits.length === 1 ? hits[0]! : null;
    if (!pr) return plain;
    const { Icon, tint } = PR_LOOK[pr.state === "open" && pr.draft ? "draft" : pr.state];
    const url = pr.url;
    return (
      <Text style={{ color: color.link }} accessibilityRole="link" accessibilityHint={pr.title} onPress={url ? () => openLink(url, owner) : undefined}>
        <RowIcon icon={Icon} tint={colorOf(tint.replace("text-", ""))} />#{pr.number}
      </Text>
    );
  }
  const command = listed?.find((each) => each.label === word || each.label === `/${word}`);
  if (command) {
    return (
      <Text style={{ color: COMMAND_TONES[command.kind] }}>
        <CommandIcon command={command} sm />
        {command.label}
      </Text>
    );
  }
  const row = word !== owner ? rows.find((each) => each.id === word) : undefined;
  const hit = row ? undefined : found[word.replace(LINE, "")];
  // A folder: the checkout's in Files at it (the phone gets its path in the checkout), any other in This computer's browser.
  const browse = hit?.folder ? () => sheet.set(hit.outside ? { kind: "files", id: owner, mac: hit.at ?? hit.path } : { kind: "files", id: owner, at: hit.path.replace(/\/+$/, "") }) : undefined;
  if (hit?.folder && !hit.outside) {
    return (
      <Text style={{ color: color.link }} accessibilityRole="link" onPress={browse}>
        <RowIcon icon={Folder} />
        {hit.path.slice(hit.path.lastIndexOf("/") + 1)}
      </Text>
    );
  }
  if (hit) {
    const copy = view && (() => view(hit.path));
    const open = hit.folder ? browse : hit.opens && !hit.image && !hit.outside ? () => sheet.set({ kind: "file", id: owner, path: hit.path }) : copy;
    return <FileRef word={label ?? word} open={open ?? undefined} />;
  }
  if (!row) return plain;
  const title = row.title || SIDEBAR_WORDS.untitled;
  const open = () => {
    openThread(row.id);
    // Pushed, so back returns to the session it was named in [D60].
    navigation.push("thread", { id: row.id, title });
  };
  return (
    <Text style={{ color: color.link }} accessibilityRole="link" onPress={open}>
      {row.worker ? <WorkerGlyph id={row.id} className="size-icon-sm" /> : <RowIcon icon={Chat} tint={color.link} />}
      {title}
    </Text>
  );
}
