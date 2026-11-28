// The session's project's files, as the desktop's Files (files/views.tsx, tree.tsx): git's listing of its checkout,
// the filename search, a file opened read only in the sheet's place (FileBody), an image in its viewer. Phone-only: a
// folder opens in the list's place, with a way back, rather than under its row; no change letters (Changes has them);
// what git ignores isn't listed (D115: git's listing alone), nor a folder chat's repos (one it hasn't claimed is the
// project's own folder), which stay the Mac's.
// And This Mac: its folders outside the project (`browse`, power (e)), a file or folder from them put in the message by
// its path, a file attached from there, a folder started in or added as a project; each of those signed with Face ID
// over its path as the Mac resolved it, shown whole first (crates/daemon/src/remote/paths.rs).
import { useNavigation } from "@react-navigation/native";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import type { Frame } from "../../../app/shared/client";
import { baseName, buildTree, dirName, type FileList, FILES_WORDS, folderIn, macWord, thisMac } from "../../../app/shared/files";
import { newProjectId } from "../../../app/shared/rows";
import { failure } from "../../../app/shared/session/run";
import { ChatCompose, ChevronLeft, ChevronRight, Desktop, DotsHorizontal, Folder, FolderPlus, Paperclip } from "../../../app/ui/src/icons";
import { FileIcon } from "../../../app/ui/src/icons/file-types";
import { Confirm } from "../act/Confirm";
import { canned, chipInto, forMac, newId } from "../compose/state";
import { ask } from "../link";
import { lists } from "../mac/mac";
import { type Power, refusal } from "../powers/powers";
import { color, radius, space, spacing, text } from "../theme";
import { FileBody } from "./Changes";
import { Line, MenuItem, MenuSheet, Sheet, st as sheet } from "./Sheet";
import { isMac } from "../pair/pair";

/** Waits this long after typing before the search is asked, as Notes' does. */
const SEARCH_AFTER_MS = 120;
const NO_MARKS = { files: {}, folders: {} };

/** `file`, `mac`: a file or a Mac folder opened from the start (a sample screen). */
export function Files({ id, file: first, mac: folder, onClose }: { id: string; file?: string; mac?: string; onClose: () => void }) {
  const [file, setFile] = useState<string | null>(first ?? null);
  const [at, setAt] = useState(first ? dirName(first) : "");
  // The Mac folder shown (`~` to start), or none: the project's.
  const [mac, setMac] = useState<string | null>(folder ?? null);
  return (
    <Sheet title={file ? baseName(file) : mac !== null ? thisMac(isMac()) : "Files"} description={file ?? (mac === null ? at || undefined : undefined)} onClose={onClose}>
      <View style={st.tab}>
        {mac !== null ? (
          <MacFiles id={id} path={mac} onPath={setMac} onBack={() => setMac(null)} onDone={onClose} />
        ) : file ? (
          <>
            <Back title={at || "All files"} onPress={() => setFile(null)} />
            <View style={st.pad}>
              <FileBody id={id} path={file} />
            </View>
          </>
        ) : (
          <ProjectFiles id={id} at={at} onAt={setAt} onOpen={setFile} onMac={() => setMac("~")} />
        )}
      </View>
    </Sheet>
  );
}

/** The way back, the desktop's "All files" in Changes' bar. */
export function Back({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <View style={st.bar}>
      <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [st.back, pressed && { backgroundColor: color.fill }]}>
        <ChevronLeft className="size-icon-xs text-muted-foreground" />
        <Text style={st.backText} numberOfLines={1}>{title}</Text>
      </Pressable>
    </View>
  );
}

/** A folder's row: its name and a chevron; `onPress` none for one that can't open. */
export function FolderRow({ name, onPress }: { name: string; onPress?: () => void }) {
  return (
    <Line icon={<Folder className="size-icon-sm text-muted-foreground" />} end={onPress ? <ChevronRight className="size-icon-sm text-muted-foreground" /> : undefined} onPress={onPress} label={name}>
      <Text style={sheet.lineText} numberOfLines={1}>{name}</Text>
    </Line>
  );
}

export function FileRow({ path, detail, onPress }: { path: string; detail?: string; onPress?: () => void }) {
  return (
    <Line icon={<FileIcon name={path} />} onPress={onPress} label={path}>
      <Text style={sheet.lineText} numberOfLines={1}>
        {baseName(path)}
        {detail ? <Text style={st.detail}>{`  ${detail}`}</Text> : null}
      </Text>
    </Line>
  );
}

function ProjectFiles({ id, at, onAt, onOpen, onMac }: { id: string; at: string; onAt: (path: string) => void; onOpen: (path: string) => void; onMac: () => void }) {
  const { run } = forMac();
  const [list, setList] = useState<FileList | { error: string } | null>(null);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<string[] | null>(null);
  useEffect(() => {
    let live = true;
    void run(["source", id, "files"]).then((reply) => live && setList(reply.ok ? reply.list : { error: failure(reply) }));
    return () => void (live = false);
  }, [id]);
  useEffect(() => {
    const q = query.trim();
    if (!q) return setFound(null);
    let live = true;
    const timer = setTimeout(() => void run(["source", id, "find", q]).then((reply) => live && setFound(reply.ok ? reply.found : [])), SEARCH_AFTER_MS);
    return () => ((live = false), clearTimeout(timer));
  }, [id, query]);
  if (list && "error" in list) return <Text accessibilityRole="alert" style={[sheet.error, st.pad]}>{FILES_WORDS.couldntList(list.error)}</Text>;
  const tree = list ? buildTree(list, NO_MARKS, {}) : null;
  const folder = tree ? (at ? folderIn(tree.root, at) : tree.root) : null;
  const under = (name: string) => (at ? `${at}/${name}` : name);
  const names = folder ? [...folder.folders.keys()] : [];
  return (
    <>
      <View style={st.bar}>
        <TextInput style={st.search} value={query} onChangeText={setQuery} placeholder={FILES_WORDS.filter} accessibilityLabel="Filter files" placeholderTextColor={color.placeholder} clearButtonMode="while-editing" autoCapitalize="none" autoCorrect={false} />
      </View>
      {found ? (
        found.length === 0 ? <Text style={st.empty}>{FILES_WORDS.noMatch}</Text> : found.map((path) => <FileRow key={path} path={path} detail={dirName(path)} onPress={() => onOpen(path)} />)
      ) : !folder || !list ? null : (
        <>
          {at ? (
            <Back title={dirName(at) || "All files"} onPress={() => onAt(dirName(at))} />
          ) : (
            <Line icon={<Desktop className="size-icon-sm text-muted-foreground" />} end={<ChevronRight className="size-icon-sm text-muted-foreground" />} onPress={onMac} label={thisMac(isMac())}>
              <Text style={sheet.lineText}>{thisMac(isMac())}</Text>
            </Line>
          )}
          {names.length + folder.files.length === 0 ? <Text style={st.empty}>{FILES_WORDS.none}</Text> : null}
          {names.sort((a, b) => a.localeCompare(b)).map((name) => <FolderRow key={name} name={name} onPress={() => onAt(under(name))} />)}
          {[...folder.files].sort((a, b) => baseName(a).localeCompare(baseName(b))).map((path) => <FileRow key={path} path={path} onPress={() => onOpen(path)} />)}
          {list.truncated ? <Text style={[sheet.note, st.pad]}>{FILES_WORDS.truncated(list.files.length)}</Text> : null}
        </>
      )}
    </>
  );
}

/** A Mac folder's entry as `browse` gives it: `path`, its own resolved form (a link's, where it leads). */
type Entry = { name: string; folder: boolean; path: string };
type Browsed = { path: string; up: string | null; entries: Entry[]; truncated: boolean };
const ICON = "size-icon-md text-muted-foreground";
const OUTSIDE = "It's outside this session's project, so this iPhone does it only with Face ID.";
export const ATTACH_WORDS = {
  // Read as it's shown: the computer signed in to then.
  get title() {
    return `Attach this file from your ${macWord(isMac())}?`;
  },
  body: OUTSIDE,
};

/** This Mac's folder `path` (`~`: home), its folders opening in its place; a file's tap and a folder's ⋯ say what to do with it. */
function MacFiles({ id, path, onPath, onBack, onDone }: { id: string; path: string; onPath: (path: string) => void; onBack: () => void; onDone: () => void }) {
  const { files } = forMac();
  const navigation = useNavigation<{ popToTop: () => void; navigate: (screen: "start", params: { folder: string; name: string }) => void }>();
  // Signed in again: a read that failed meanwhile is asked again.
  const ready = useSyncExternalStore(lists.subscribe, () => lists.get().ready);
  const [read, setRead] = useState<Browsed | { error: string } | null>(null);
  const [menu, setMenu] = useState<Entry | null>(null);
  const [next, setNext] = useState<(() => void) | null>(null);
  const [asking, setAsking] = useState<(Power & { then: (reply: Frame) => void }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setRead(null);
    // A sample screen's canned folder, else the Mac's.
    const asked = canned.reply?.(["browse", path]) ?? ask({ op: "browse", path }).catch(() => ({ ok: false, error: "closed" }));
    void Promise.resolve(asked).then((reply) => live && setRead(reply.ok ? (reply as Browsed) : { error: refusal(reply) }));
    return () => void (live = false);
  }, [path, ready]);
  const pick = (then: () => void) => setNext(() => then);
  const mention = (entry: Entry) => {
    chipInto.set({ id, chip: { kind: "mention", type: entry.folder ? "folder" : "file", id: entry.path, label: entry.path } });
    onDone();
  };
  const attach = (entry: Entry) => {
    const file = newId();
    const ready = files.of(id).tiles.filter((each) => files.of(id).all.get(each)?.state === "ready");
    // Rust keeps it by a name with no folder in it, not hidden, never read as a flag.
    const name = entry.name.replace(/\//g, "_").replace(/^[.-]+/, "") || "File";
    const args = ["attach", id, "add", file, name, ...(ready.length > 0 ? ["--in", ready.join(",")] : []), "--path", entry.path];
    setAsking({ ...ATTACH_WORDS, shown: entry.path, args, then: (reply) => (reply.ok ? (files.restore(id, [file]), onDone()) : setError(refusal(reply))) });
  };
  const addProject = (entry: Entry) =>
    setAsking({
      title: "Add this folder as a project?",
      body: `Your ${macWord(isMac())} adds it as its own Add project does. ` + OUTSIDE,
      shown: entry.path,
      args: ["projects", "add", entry.path, "--id", newProjectId()],
      then: (reply) => (reply.ok ? Alert.alert(`Added ${reply.project?.name ?? entry.name}`) : setError(refusal(reply))),
    });
  const newChat = (entry: Entry) => {
    onDone();
    // From the sessions list, as New chat opens: the thread goes, and the new one takes Start's place.
    navigation.popToTop();
    navigation.navigate("start", { folder: entry.path, name: entry.name });
  };
  if (!read) return null;
  if ("error" in read) {
    return (
      <>
        <Back title="Files" onPress={onBack} />
        <Text accessibilityRole="alert" style={[sheet.error, st.pad]}>{read.error}</Text>
      </>
    );
  }
  return (
    <>
      <Back title={read.up ? baseName(read.up) || "/" : "Files"} onPress={read.up ? () => onPath(read.up!) : onBack} />
      <Text selectable style={[sheet.note, st.where]}>{read.path}</Text>
      {error ? <Text accessibilityRole="alert" style={[sheet.error, st.where]}>{error}</Text> : null}
      {read.entries.length === 0 ? <Text style={st.empty}>{FILES_WORDS.none}</Text> : null}
      {read.entries.map((entry) =>
        entry.folder ? (
          <Line
            key={entry.path}
            icon={<Folder className="size-icon-sm text-muted-foreground" />}
            onPress={() => onPath(entry.path)}
            label={entry.name}
            end={
              <Pressable accessibilityRole="button" accessibilityLabel="More" onPress={() => (setNext(null), setMenu(entry))} hitSlop={space(2)} style={({ pressed }) => [st.more, pressed && { backgroundColor: color.fill }]}>
                <DotsHorizontal className="size-icon-sm text-muted-foreground" />
              </Pressable>
            }
          >
            <Text style={sheet.lineText} numberOfLines={1}>{entry.name}</Text>
          </Line>
        ) : (
          <FileRow key={entry.path} path={entry.path} onPress={() => (setNext(null), setMenu(entry))} />
        ),
      )}
      {read.truncated ? <Text style={[sheet.note, st.pad]}>Only the first {read.entries.length.toLocaleString()} are listed.</Text> : null}
      {menu ? (
        // A pick acts once the menu has gone: iOS shows one at a time.
        <MenuSheet visible={next === null} onClose={() => setMenu(null)} onDismiss={() => (next?.(), setMenu(null))}>
          <MenuItem icon={<ChatCompose className={ICON} />} title="Add to message" onPress={() => pick(() => mention(menu))} />
          {menu.folder ? (
            <>
              <MenuItem icon={<ChatCompose className={ICON} />} title="New chat here" onPress={() => pick(() => newChat(menu))} />
              <MenuItem icon={<FolderPlus className={ICON} />} title="Add as project" onPress={() => pick(() => addProject(menu))} />
            </>
          ) : (
            <MenuItem icon={<Paperclip className={ICON} />} title="Attach to message" onPress={() => pick(() => attach(menu))} />
          )}
        </MenuSheet>
      ) : null}
      {asking ? (
        <Confirm
          title={asking.title}
          body={asking.body}
          shown={asking.shown}
          args={asking.args}
          onDone={(reply) => {
            setAsking(null);
            setError(null);
            if (reply) asking.then(reply);
          }}
        />
      ) : null}
    </>
  );
}

export const st = StyleSheet.create({
  // The tab's own background, out to the sheet's edges, as Notes'.
  tab: { marginHorizontal: -space(5), backgroundColor: color.background, minHeight: space(60) },
  bar: { flexDirection: "row", alignItems: "center", minHeight: spacing.panelHeader, gap: space(1), paddingHorizontal: space(2), borderBottomWidth: 1, borderBottomColor: color.border },
  search: { ...text.sm, flex: 1, minHeight: spacing.controlSm, borderRadius: radius.control, backgroundColor: color.fill, paddingHorizontal: space(2.5), color: color.foreground },
  back: { flexDirection: "row", alignItems: "center", height: spacing.controlXs, gap: space(1), paddingHorizontal: space(1.5), borderRadius: radius.control, flexShrink: 1 },
  backText: { ...text.sm, color: color.mutedForeground, flexShrink: 1 },
  empty: { ...text.sm, color: color.quietForeground, paddingVertical: space(8), textAlign: "center" },
  detail: { color: color.mutedForeground },
  pad: { padding: space(4) },
  where: { paddingHorizontal: space(4), paddingTop: space(2) },
  more: { width: spacing.controlSm, height: spacing.controlSm, alignItems: "center", justifyContent: "center", borderRadius: radius.control },
});
