// The session's project's files, as the desktop's Files (files/views.tsx, tree.tsx): git's listing of its checkout,
// the filename search, a file opened read only in the sheet's place (FileBody), an image in its viewer. Phone-only: a
// folder opens in the list's place, with a way back, rather than under its row; no change letters (Changes has them);
// what git ignores isn't listed (D115: git's listing alone), nor a folder chat's repos (one it hasn't claimed is the
// project's own folder), which stay the Mac's.
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { baseName, buildTree, dirName, type FileList, FILES_WORDS, folderIn } from "../../../app/shared/files";
import { failure } from "../../../app/shared/session/run";
import { ChevronLeft, ChevronRight, Folder } from "../../../app/ui/src/icons";
import { FileIcon } from "../../../app/ui/src/icons/file-types";
import { forMac } from "../compose/state";
import { color, radius, space, spacing, text } from "../theme";
import { FileBody } from "./Changes";
import { Line, Sheet, st as sheet } from "./Sheet";

/** Waits this long after typing before the search is asked, as Notes' does. */
const SEARCH_AFTER_MS = 120;
const NO_MARKS = { files: {}, folders: {} };

/** `file`: one opened from the start (a sample screen). */
export function Files({ id, file: first, onClose }: { id: string; file?: string; onClose: () => void }) {
  const [file, setFile] = useState<string | null>(first ?? null);
  const [at, setAt] = useState(first ? dirName(first) : "");
  return (
    <Sheet title={file ? baseName(file) : "Files"} description={file ?? (at || undefined)} onClose={onClose}>
      <View style={st.tab}>
        {file ? (
          <>
            <Back title={at || "All files"} onPress={() => setFile(null)} />
            <View style={st.pad}>
              <FileBody id={id} path={file} />
            </View>
          </>
        ) : (
          <ProjectFiles id={id} at={at} onAt={setAt} onOpen={setFile} />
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

function ProjectFiles({ id, at, onAt, onOpen }: { id: string; at: string; onAt: (path: string) => void; onOpen: (path: string) => void }) {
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
          {at ? <Back title={dirName(at) || "All files"} onPress={() => onAt(dirName(at))} /> : null}
          {names.length + folder.files.length === 0 ? <Text style={st.empty}>{FILES_WORDS.none}</Text> : null}
          {names.sort((a, b) => a.localeCompare(b)).map((name) => <FolderRow key={name} name={name} onPress={() => onAt(under(name))} />)}
          {[...folder.files].sort((a, b) => baseName(a).localeCompare(baseName(b))).map((path) => <FileRow key={path} path={path} onPress={() => onOpen(path)} />)}
          {list.truncated ? <Text style={[sheet.note, st.pad]}>{FILES_WORDS.truncated(list.files.length)}</Text> : null}
        </>
      )}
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
});
