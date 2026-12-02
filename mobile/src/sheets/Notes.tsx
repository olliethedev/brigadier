// Project notes, Markdown edits kept on their revision, starters and earlier note chats.
import { Skeleton } from "../Loader";
import { File } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";
import { ActionSheetIOS, Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { decoded, EMOJI, headOf, type Listed, nameFor, NOTE_IMAGE, NOTE_KINDS, NOTE_WORDS, type Picture, pictureOf, splitHead, UNTITLED_NOTE, written } from "../../../app/shared/notes";
import { ago } from "../../../app/shared/rows";
import { failure } from "../../../app/shared/session/run";
import { Chat, ChevronLeft, DotsHorizontal, EditPencil, ImageSquare, MagnifyingGlassSmSearch, Pin, Plus, StickyNote, Trash, Unpin } from "../../../app/ui/src/icons";
import { DialogButton } from "../Button";
import { Input } from "../kit";
import { signed } from "../act/act";
import { macNow } from "../link";
import { lists } from "../mac/mac";
import { Choice } from "../settings/parts";
import { forMac, newId } from "../compose/state";
import { keepImage, ThreadImage } from "../thread/Image";
import { Markdown } from "../thread/Markdown";
import { AnswerRefs } from "../thread/Refs";
import { color, fontWeight, opacity, radius, space, text, touch } from "../theme";
import { Card, group, icon } from "./group";
import { Line, MenuItem, MenuSheet, Sheet, st as sheet } from "./Sheet";
import { ErrorState } from "../thread/rows/parts";

/** Waits this long after typing before the search is asked, as the desktop's. */
const SEARCH_AFTER_MS = 120;
type Read = { head: string; body: string; revision: string; title: string; chat: string | null };

const ProjectScope = createContext<string | undefined>(undefined);
function useNoteRun() {
  const project = useContext(ProjectScope);
  const {run} = forMac();
  return {run: (args: string[]) => run([...args, ...(project ? ["--project", project] : [])]), project};
}
const STARTERS = [
  {name: "Blank note", head: "", body: ""},
  {name: "Checklist", head: "✅ Checklist", body: "- [ ] First thing\n- [ ] Next thing\n"},
  {name: "Meeting notes", head: "🗓️ Meeting notes", body: "## Who\n\n## What we said\n\n## Next steps\n- "},
  {name: "Bug report", head: "🐛 Bug report", body: "## What happens\n\n## Steps\n1. \n\n## Expected\n"},
];

/** `note`: one opened from the start (Save as note); `onChat`: its chat, made (signed) when it has none. */
export function Notes({ id, note: first, onChat, onOpen, onClose }: { id: string; note?: string; onChat?: (note: string, name: string, chat: string | null) => void; onOpen?: (id: string, title: string) => void; onClose: () => void }) {
  const [open, setOpen] = useState<string | null>(first ?? null);
  const [project, setProject] = useState("");
  const projects = useSyncExternalStore(lists.subscribe, () => lists.get().projects);
  const home = id === "@home";
  const chat = async (note: string, name: string, kept: string | null) => {
    if (onChat) return onChat(note, name, kept);
    if (kept) {onClose(); onOpen?.(kept, name); return;}
    const computer = macNow();
    const {run} = forMac();
    const reply = await run(["models", ...(project ? ["--project", project] : [])]);
    if (macNow() !== computer) return Alert.alert("The computer changed. Open the note again.");
    const group = reply.groups?.find((g: {unavailable?: string; models: unknown[]}) => !g.unavailable && g.models?.length);
    if (!group) return Alert.alert("No model is available on this computer.");
    const result = await signed(["note", id, "chat", note, newId(), "--backend", group.provider, "--model", group.models[0].id, ...(project ? ["--project", project] : [])]);
    if (!result.ok) return Alert.alert(failure(result));
    onClose(); onOpen?.(String(result.chat), name);
  };
  return <ProjectScope.Provider value={home ? project || undefined : undefined}>
    <Sheet title="Notes" onClose={onClose}>
      <View style={st.tab}>
        {home ? <Choice label="Project" value={project} options={[{value: "", label: "Chats without a project"}, ...projects.map((p) => ({value: p.id, label: p.name}))]} onChange={(p) => {setProject(p); setOpen(null);}} /> : null}
        {open ? <NotePage key={`${project}/${open}`} id={id} note={open} onBack={() => setOpen(null)} onChat={(...args) => void chat(...args)} /> : <NoteList key={project} id={id} onOpen={setOpen} />}
      </View>
    </Sheet>
  </ProjectScope.Provider>;
}

function NoteList({ id, onOpen }: { id: string; onOpen: (note: string) => void }) {
  const { run } = useNoteRun();
  const [notes, setNotes] = useState<Listed[] | null>(null);
  // A refused read is said, with Try again, never taken for "No notes".
  const [failed, setFailed] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [version, setVersion] = useState(0);
  const [menu, setMenu] = useState<Listed | null>(null);
  const [next, setNext] = useState<(() => void) | null>(null);
  useEffect(() => {
    let live = true;
    const q = query.trim();
    const timer = setTimeout(() => void run(["note", id, "list", ...(q ? ["--q", q] : [])]).then((reply) => live && (reply.ok ? (setNotes(Array.isArray(reply.notes) ? reply.notes : []), setFailed(null)) : setFailed(failure(reply)))), q ? SEARCH_AFTER_MS : 0);
    return () => ((live = false), clearTimeout(timer));
  }, [id, query, version]);
  const act = (args: string[]) => void run(["note", id, ...args]).then((reply) => (reply.ok ? setVersion((n) => n + 1) : Alert.alert(failure(reply))));
  const create = () => ActionSheetIOS.showActionSheetWithOptions({title: "New note", options: [...STARTERS.map((s) => s.name), "Cancel"], cancelButtonIndex: STARTERS.length}, (at) => {
    const starter = STARTERS[at];
    if (!starter) return;
    const note = newId();
    if (!starter.head) return onOpen(note);
    void run(["note", id, "write", note, starter.head, starter.body]).then((r) => r.ok ? onOpen(note) : Alert.alert(failure(r)));
  });
  const pick = (then: () => void) => setNext(() => then);
  const rename = (row: Listed) =>
    Alert.prompt("Rename note", undefined, [{ text: "Cancel", style: "cancel" }, { text: "Rename", onPress: (name) => name?.trim() && name.trim() !== row.name && act(["rename", row.id, name.trim()]) }], "plain-text", row.name);
  const remove = (row: Listed) =>
    Alert.alert(NOTE_WORDS.deleteTitle, `“${row.title || UNTITLED_NOTE}” ${NOTE_WORDS.deleted}`, [{ text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: () => act(["delete", row.id]) }]);
  return (
    <>
      <View style={st.bar}>
        <Input label={NOTE_WORDS.search} icon={<MagnifyingGlassSmSearch width={17} height={17} color={color.mutedForeground} />} value={query} onChange={setQuery} style={st.grow} />
        <Pressable accessibilityRole="button" accessibilityLabel={NOTE_WORDS.new} onPress={create} hitSlop={space(2)} style={({ pressed }) => [st.icon, pressed && { backgroundColor: color.fill }]}>
          <Plus width={20} height={20} color={color.link} />
        </Pressable>
      </View>
      {failed ? <ErrorState summary={failed} onRetry={() => setVersion((n) => n + 1)} /> : null}
      {!notes && !failed ? <Skeleton words="Reading notes…" /> : null}
      {notes && !notes.length && !failed ? <Text style={group.empty}>{query ? NOTE_WORDS.noMatch : NOTE_WORDS.none}</Text> : null}
      {notes?.length ? <Card>{notes.map((row) => {
        const { emoji } = splitHead(row.head);
        return (
          <Line
            key={row.id}
            label={`${row.title || UNTITLED_NOTE}${row.pinned ? ", pinned" : ""}`}
            onPress={() => onOpen(row.id)}
            icon={emoji ? <Text style={sheet.lineText}>{emoji}</Text> : icon(StickyNote)}
            end={
              <Pressable accessibilityRole="button" accessibilityLabel="More" onPress={() => (setNext(null), setMenu(row))} hitSlop={space(2)} style={({ pressed }) => [st.icon, pressed && { backgroundColor: color.fill }]}>
                {icon(DotsHorizontal)}
              </Pressable>
            }
          >
            <View style={st.line}>
              <Text style={[sheet.lineText, st.grow]} numberOfLines={1}>{row.title || UNTITLED_NOTE}</Text>
              {row.pinned ? <Pin width={13} height={13} color={color.mutedForeground} /> : null}
            </View>
            {/* The time leads the line under the name, as the desktop's list. */}
            <Text style={group.detail} numberOfLines={1}>{ago(row.at, Date.now())}  {row.preview}</Text>
            {row.match ? <Text style={group.detail} numberOfLines={1}>{row.match}</Text> : null}
          </Line>
        );
      })}</Card> : null}
      {menu ? (
        // A pick acts once the menu has gone: iOS shows one at a time.
        <MenuSheet visible={next === null} onClose={() => setMenu(null)} onDismiss={() => (next?.(), setMenu(null))}>
          <MenuItem icon={icon(EditPencil)} title="Rename" onPress={() => pick(() => rename(menu))} />
          <MenuItem icon={icon(menu.pinned ? Unpin : Pin)} title={menu.pinned ? "Unpin" : "Pin"} onPress={() => pick(() => act(["pin", menu.id, menu.pinned ? "off" : "on"]))} />
          <MenuItem icon={icon(Trash)} title="Delete" onPress={() => pick(() => remove(menu))} />
        </MenuSheet>
      ) : null}
    </>
  );
}

function NotePage({ id, note, onBack, onChat }: { id: string; note: string; onBack: () => void; onChat: (note: string, name: string, chat: string | null) => void }) {
  const { run } = useNoteRun();
  const [read, setRead] = useState<Read | { error: string } | null>(null);
  const [edit, setEdit] = useState<{ title: string; body: string; emoji?: string } | null>(null);
  const [conflict, setConflict] = useState<Read | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<string[]>([]);
  const [selection, setSelection] = useState({start: 0, end: 0});
  const {project} = useNoteRun();
  const rows = useSyncExternalStore(lists.subscribe, () => lists.get().rows);
  useEffect(() => { void run(["note", id, "chats"]).then((r) => r.ok && setHistory(r.chats)); }, [id, note]);
  const take = (reply: Record<string, any>): Read => ({ head: reply.head, body: reply.body, revision: reply.revision, title: reply.title, chat: reply.chat ?? null });
  useEffect(() => {
    let live = true;
    void run(["note", id, "read", note]).then((reply) => {
      if (!live) return;
      setRead(reply.ok ? take(reply) : { error: failure(reply) });
      // A new note starts in its text, as the desktop's.
      if (reply.ok && !reply.head && !reply.body) setEdit({ title: "", body: "" });
    });
    return () => void (live = false);
  }, [id, note]);
  if (!read) return <Skeleton words="Reading note…" />;
  if ("error" in read) return <Text accessibilityRole="alert" style={sheet.error}>{read.error}</Text>;
  const { emoji, title } = splitHead(read.head);
  const name = read.title || UNTITLED_NOTE;
  // Kept on `base`; refused when the note changed since, with what it holds now.
  const save = async (base: string | null, mine = edit) => {
    if (!mine) return;
    setBusy(true);
    setError(null);
    const reply = await run(["note", id, "write", note, headOf({ emoji: mine.emoji ?? emoji, title: mine.title.trim() }), mine.body, ...(base ? ["--base", base] : [])]);
    setBusy(false);
    if (reply.conflict) return setConflict(take(reply));
    if (!reply.ok) return setError(failure(reply));
    setConflict(null);
    setEdit(null);
    setRead({ ...read, head: headOf({ emoji: mine.emoji ?? emoji, title: mine.title.trim() }), body: mine.body, revision: reply.revision, title: reply.title });
  };
  const theirs = (their: Read) => (setConflict(null), setRead(their), setEdit(null));
  // Typing waits while a save or an image is under way, so neither lands on words it didn't see.
  const image = async () => {
    setBusy(true);
    await addImage(run, id, note, (md) => setEdit((was) => was && { ...was, body: `${was.body.trimEnd()}\n\n${md}\n` }), id === "@home" && project ? `@home:${project}` : id);
    setBusy(false);
  };
  const earlier = () => ActionSheetIOS.showActionSheetWithOptions({title: "Earlier note chats", options: [...history.map((c) => rows.find((r) => r.id === c)?.title || c), "Cancel"], cancelButtonIndex: history.length}, (at) => {
    const chat = history[at]; if (!chat) return;
    void signed(["note", id, "chat", note, chat, "--open", ...(project ? ["--project", project] : [])]).then((r) => r.ok ? onChat(note, name, chat) : Alert.alert(failure(r)));
  });
  const format = (before: string, after = "") => {
    if (!edit) return;
    setEdit({...edit, body: edit.body.slice(0, selection.start) + before + edit.body.slice(selection.start, selection.end) + after + edit.body.slice(selection.end)});
  };
  return (
    <>
      <View style={st.bar}>
        <Pressable accessibilityRole="button" onPress={onBack} style={({ pressed }) => [group.back, pressed && { opacity: opacity.dialogClose }]}>
          <ChevronLeft width={17} height={17} color={color.link} />
          <Text style={group.backText}>All notes</Text>
        </Pressable>
        <View style={st.grow} />
        {edit ? null : (
          <>
            {history.length ? <DialogButton title="History" size="sm" variant="soft" onPress={earlier} /> : null}
            <DialogButton title="Edit" variant="link-blue" size="lg" onPress={() => setEdit({ title, body: read.body })} />
            <Pressable accessibilityRole="button" accessibilityLabel={NOTE_WORDS.chat} onPress={() => onChat(note, name, read.chat)} hitSlop={space(2)} style={({ pressed }) => [st.icon, pressed && { backgroundColor: color.fill }]}>
              <Chat width={20} height={20} color={color.link} />
            </Pressable>
          </>
        )}
      </View>
      {conflict ? (
        <View accessibilityRole="alert" style={st.banner}>
          <Text style={sheet.body}>{NOTE_WORDS.conflict}</Text>
          <View style={st.buttons}>
            <DialogButton title={NOTE_WORDS.mine} variant="secondary" size="lg" disabled={busy} onPress={() => void save(conflict.revision)} />
            <DialogButton title={NOTE_WORDS.theirs} variant="secondary" size="lg" disabled={busy} onPress={() => theirs(conflict)} />
          </View>
        </View>
      ) : null}
      {error ? <Text accessibilityRole="alert" style={sheet.error}>{error}</Text> : null}
      {edit ? (
        <View style={st.page}>
          <Choice label="Note emoji" value={edit.emoji ?? emoji ?? ""} options={[{value: "", label: "No emoji"}, ...EMOJI.map((value) => ({value, label: value}))]} onChange={(value) => setEdit({...edit, emoji: value})} />
          <Input label="Note name" textStyle={{ fontWeight: fontWeight.semibold }} placeholder={read.title || UNTITLED_NOTE} editable={!busy} value={edit.title} onChange={(next) => setEdit({ ...edit, title: next })} />
          <ScrollView horizontal contentContainerStyle={{gap: space(2)}}>{[["Heading", "\n## ", ""], ["Bold", "**", "**"], ["Italic", "_", "_"], ["List", "\n- ", ""], ["Checklist", "\n- [ ] ", ""], ["Quote", "\n> ", ""], ["Code", "`", "`"]].map(([label, before, after]) => <DialogButton key={label} title={label!} variant="soft" size="sm" disabled={busy} onPress={() => format(before!, after)} />)}</ScrollView>
          <Input label={name} placeholder="" textStyle={{ minHeight: space(40) }} onSelectionChange={(e) => setSelection(e.nativeEvent.selection)} multiline editable={!busy} autoFocus={!read.body} value={edit.body} onChange={(next) => setEdit({ ...edit, body: next })} />
          <View style={st.buttons}>
            <Pressable accessibilityRole="button" accessibilityLabel="Add an image" accessibilityState={{ disabled: busy }} disabled={busy} onPress={() => void image()} hitSlop={space(2)} style={({ pressed }) => [st.icon, pressed && { backgroundColor: color.fill }]}>
              <ImageSquare width={20} height={20} color={color.link} />
            </Pressable>
            <View style={st.grow} />
            <DialogButton title="Cancel" variant="secondary" size="lg" disabled={busy} onPress={() => (setEdit(null), setConflict(null), setError(null))} />
            <DialogButton title="Done" size="lg" busy={busy} onPress={() => void save(read.revision)} />
          </View>
        </View>
      ) : (
        <View style={st.page}>
          <Text style={st.title}>{emoji ? `${emoji} ` : ""}{title || name}</Text>
          <NoteBody id={id === "@home" && project ? `@home:${project}` : id} body={read.body} />
        </View>
      )}
    </>
  );
}

/**
 * A note's text drawn as an answer's, its own images whole between the words around them.
 * shortcut: an image splits the Markdown it sits in (a list, a table, a fence), so one inside a list ends that list; draw images inline in Markdown.tsx if notes put many there.
 */
function NoteBody({ id, body }: { id: string; body: string }) {
  const pieces: (string | Picture)[] = [];
  let at = 0;
  for (const match of body.matchAll(new RegExp(NOTE_IMAGE.source, "gi"))) {
    pieces.push(body.slice(at, match.index), pictureOf(match));
    at = match.index + match[0].length;
  }
  pieces.push(body.slice(at));
  return (
    <AnswerRefs text={body} done>
      {pieces.map((piece, index) =>
        typeof piece === "string" ? (
          piece.trim() ? <Markdown key={index} text={piece.trim()} keep={`note:${index}`} /> : null
        ) : (
          <ThreadImage key={index} owner={id} attachment={`${piece.note}.images/${decoded(piece.path)}`} mime={mimeOf(piece.path)} label={piece.alt || "Image"} style={st.image} whole />
        ),
      )}
    </AnswerRefs>
  );
}

const mimeOf = (path: string) => Object.keys(NOTE_KINDS).find((mime) => path.toLowerCase().endsWith(`.${NOTE_KINDS[mime]}`)) ?? (/\.jpeg$/i.test(path) ? "image/jpeg" : "image/png");

/** A photo into the note's images folder, then its Markdown to the edit; the Mac checks it is an image. */
async function addImage(run: ReturnType<typeof useNoteRun>["run"], id: string, note: string, onAdded: (markdown: string) => void, cacheOwner = id) {
  const got = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible }).catch(() => null);
  const asset = got && !got.canceled ? got.assets[0] : null;
  if (!asset) return;
  const kind = asset.mimeType ? NOTE_KINDS[asset.mimeType] : undefined;
  if (!kind) return Alert.alert(NOTE_WORDS.kinds);
  const stem = (asset.fileName ?? "image").replace(/\.[^.]*$/, "");
  const path = nameFor(stem, kind);
  try {
    const data = await new File(asset.uri).base64();
    const reply = await run(["note", id, "image", note, path, "--data", data]);
    if (!reply.ok) return Alert.alert("Couldn't add this image", failure(reply));
    keepImage(cacheOwner, `${note}.images/${path}`, `data:${asset.mimeType};base64,${data}`);
    onAdded(written({ note, path, alt: stem, title: "" }));
  } catch {
    Alert.alert("Couldn't read this image");
  }
}

const st = StyleSheet.create({
  tab: { gap: 16, minHeight: space(60) },
  bar: { flexDirection: "row", alignItems: "center", gap: space(2) },
  icon: { width: touch, height: touch, alignItems: "center", justifyContent: "center", borderRadius: radius.capsule },
  line: { flexDirection: "row", alignItems: "center", gap: space(1) },
  grow: { flex: 1 },
  page: { gap: space(3) },
  emoji: { fontSize: space(8), lineHeight: space(10) },
  title: { ...text.base, fontSize: space(6), lineHeight: space(8), fontWeight: fontWeight.semibold, color: color.foreground },
  image: { width: "100%", height: space(50), borderRadius: 12 },
  banner: { gap: space(2), padding: space(4), borderRadius: 12, backgroundColor: color.warningWash },
  buttons: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: space(2) },
});
