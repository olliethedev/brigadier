// The session's project's notes, as the desktop's notes column and note tab (note/list.tsx, shell/note-tab.tsx)
// [D913 D921]: pinned first, then the newest, searched by their whole text; a note opened in the sheet's place, drawn
// with its images, edited as its Markdown and kept on the revision read, so nothing the Mac or its chat wrote meanwhile
// is overwritten unasked. A row's ⋯ renames, pins or deletes it. Phone-only: an edit is kept on Done, not as typed; no
// emoji picker, no Keep both, no History of earlier chats, no new chat over the one it has.
import { File } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import { useEffect, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { decoded, headOf, type Listed, nameFor, NOTE_IMAGE, NOTE_KINDS, NOTE_WORDS, type Picture, pictureOf, splitHead, UNTITLED_NOTE, written } from "../../../app/shared/notes";
import { ago } from "../../../app/shared/rows";
import { failure } from "../../../app/shared/session/run";
import { Chat, ChevronLeft, DotsHorizontal, EditPencil, FileImage, Pin, Plus, StickyNote, Trash, Unpin } from "../../../app/ui/src/icons";
import { DialogButton } from "../Button";
import { forMac, newId } from "../compose/state";
import { keepImage, ThreadImage } from "../thread/Image";
import { Markdown } from "../thread/Markdown";
import { AnswerRefs } from "../thread/Refs";
import { color, fontWeight, radius, space, spacing, text } from "../theme";
import { Line, MenuItem, MenuSheet, Sheet, st as sheet } from "./Sheet";

/** Waits this long after typing before the search is asked, as the desktop's. */
const SEARCH_AFTER_MS = 120;
const ICON = "size-icon-md text-muted-foreground";
type Read = { head: string; body: string; revision: string; title: string; chat: string | null };

/** `note`: one opened from the start (Save as note); `onChat`: its chat, made with Face ID when it has none. */
export function Notes({ id, note: first, onChat, onClose }: { id: string; note?: string; onChat: (note: string, name: string, chat: string | null) => void; onClose: () => void }) {
  const [open, setOpen] = useState<string | null>(first ?? null);
  return (
    <Sheet title="Notes" onClose={onClose}>
      <View style={st.tab}>{open ? <NotePage id={id} note={open} onBack={() => setOpen(null)} onChat={onChat} /> : <NoteList id={id} onOpen={setOpen} />}</View>
    </Sheet>
  );
}

function NoteList({ id, onOpen }: { id: string; onOpen: (note: string) => void }) {
  const { run } = forMac();
  const [notes, setNotes] = useState<Listed[] | null>(null);
  const [query, setQuery] = useState("");
  const [version, setVersion] = useState(0);
  const [menu, setMenu] = useState<Listed | null>(null);
  const [next, setNext] = useState<(() => void) | null>(null);
  useEffect(() => {
    let live = true;
    const q = query.trim();
    const timer = setTimeout(() => void run(["note", id, "list", ...(q ? ["--q", q] : [])]).then((reply) => live && setNotes(reply.ok ? reply.notes : [])), q ? SEARCH_AFTER_MS : 0);
    return () => ((live = false), clearTimeout(timer));
  }, [id, query, version]);
  const act = (args: string[]) => void run(["note", id, ...args]).then((reply) => (reply.ok ? setVersion((n) => n + 1) : Alert.alert(failure(reply))));
  const pick = (then: () => void) => setNext(() => then);
  const rename = (row: Listed) =>
    Alert.prompt("Rename note", undefined, [{ text: "Cancel", style: "cancel" }, { text: "Rename", onPress: (name) => name?.trim() && name.trim() !== row.name && act(["rename", row.id, name.trim()]) }], "plain-text", row.name);
  const remove = (row: Listed) =>
    Alert.alert(NOTE_WORDS.deleteTitle, `“${row.title || UNTITLED_NOTE}” ${NOTE_WORDS.deleted}`, [{ text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: () => act(["delete", row.id]) }]);
  return (
    <>
      <View style={st.bar}>
        <TextInput style={st.search} value={query} onChangeText={setQuery} placeholder={NOTE_WORDS.search} accessibilityLabel={NOTE_WORDS.search} placeholderTextColor={color.placeholder} clearButtonMode="while-editing" />
        <Pressable accessibilityRole="button" accessibilityLabel={NOTE_WORDS.new} onPress={() => onOpen(newId())} hitSlop={space(2)} style={({ pressed }) => [st.icon, pressed && { backgroundColor: color.fill }]}>
          <Plus className={ICON} />
        </Pressable>
      </View>
      {notes && !notes.length ? <Text style={st.empty}>{query ? NOTE_WORDS.noMatch : NOTE_WORDS.none}</Text> : null}
      {(notes ?? []).map((row) => {
        const { emoji } = splitHead(row.head);
        return (
          <Line
            key={row.id}
            label={`${row.title || UNTITLED_NOTE}${row.pinned ? ", pinned" : ""}`}
            onPress={() => onOpen(row.id)}
            icon={emoji ? <Text style={sheet.body}>{emoji}</Text> : <StickyNote className="size-icon-sm text-muted-foreground" />}
            end={
              <Pressable accessibilityRole="button" accessibilityLabel="More" onPress={() => (setNext(null), setMenu(row))} hitSlop={space(2)} style={({ pressed }) => [st.icon, pressed && { backgroundColor: color.fill }]}>
                <DotsHorizontal className="size-icon-sm text-muted-foreground" />
              </Pressable>
            }
          >
            <View style={st.line}>
              <Text style={[sheet.lineText, st.grow]} numberOfLines={1}>{row.title || UNTITLED_NOTE}</Text>
              {row.pinned ? <Pin className="size-icon-sm text-muted-foreground" /> : null}
            </View>
            {/* The time leads the line under the name, as the desktop's list. */}
            <Text style={sheet.note} numberOfLines={1}>{ago(row.at, Date.now())}  {row.preview}</Text>
            {row.match ? <Text style={sheet.note} numberOfLines={1}>{row.match}</Text> : null}
          </Line>
        );
      })}
      {menu ? (
        // A pick acts once the menu has gone: iOS shows one at a time.
        <MenuSheet visible={next === null} onClose={() => setMenu(null)} onDismiss={() => (next?.(), setMenu(null))}>
          <MenuItem icon={<EditPencil className={ICON} />} title="Rename" onPress={() => pick(() => rename(menu))} />
          <MenuItem icon={menu.pinned ? <Unpin className={ICON} /> : <Pin className={ICON} />} title={menu.pinned ? "Unpin" : "Pin"} onPress={() => pick(() => act(["pin", menu.id, menu.pinned ? "off" : "on"]))} />
          <MenuItem icon={<Trash className={ICON} />} title="Delete" onPress={() => pick(() => remove(menu))} />
        </MenuSheet>
      ) : null}
    </>
  );
}

function NotePage({ id, note, onBack, onChat }: { id: string; note: string; onBack: () => void; onChat: (note: string, name: string, chat: string | null) => void }) {
  const { run } = forMac();
  const [read, setRead] = useState<Read | { error: string } | null>(null);
  const [edit, setEdit] = useState<{ title: string; body: string } | null>(null);
  const [conflict, setConflict] = useState<Read | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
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
  if (!read) return null;
  if ("error" in read) return <Text accessibilityRole="alert" style={[sheet.error, st.pad]}>{read.error}</Text>;
  const { emoji, title } = splitHead(read.head);
  const name = read.title || UNTITLED_NOTE;
  // Kept on `base`; refused when the note changed since, with what it holds now.
  const save = async (base: string | null, mine = edit) => {
    if (!mine) return;
    setBusy(true);
    setError(null);
    const reply = await run(["note", id, "write", note, headOf({ emoji, title: mine.title.trim() }), mine.body, ...(base ? ["--base", base] : [])]);
    setBusy(false);
    if (reply.conflict) return setConflict(take(reply));
    if (!reply.ok) return setError(failure(reply));
    setConflict(null);
    setEdit(null);
    setRead({ ...read, head: headOf({ emoji, title: mine.title.trim() }), body: mine.body, revision: reply.revision, title: reply.title });
  };
  const theirs = (their: Read) => (setConflict(null), setRead(their), setEdit(null));
  // Typing waits while a save or an image is under way, so neither lands on words it didn't see.
  const image = async () => {
    setBusy(true);
    await addImage(run, id, note, (md) => setEdit((was) => was && { ...was, body: `${was.body.trimEnd()}\n\n${md}\n` }));
    setBusy(false);
  };
  return (
    <>
      <View style={st.bar}>
        <Pressable accessibilityRole="button" onPress={onBack} style={({ pressed }) => [st.trigger, pressed && { backgroundColor: color.fill }]}>
          <ChevronLeft className="size-icon-xs text-muted-foreground" />
          <Text style={st.triggerText}>All notes</Text>
        </Pressable>
        <View style={st.grow} />
        {edit ? null : (
          <>
            <DialogButton title="Edit" variant="ghost" size="sm" onPress={() => setEdit({ title, body: read.body })} />
            <Pressable accessibilityRole="button" accessibilityLabel={NOTE_WORDS.chat} onPress={() => onChat(note, name, read.chat)} hitSlop={space(2)} style={({ pressed }) => [st.icon, pressed && { backgroundColor: color.fill }]}>
              <Chat className={ICON} />
            </Pressable>
          </>
        )}
      </View>
      {conflict ? (
        <View accessibilityRole="alert" style={st.banner}>
          <Text style={sheet.body}>{NOTE_WORDS.conflict}</Text>
          <View style={st.buttons}>
            <DialogButton title={NOTE_WORDS.mine} variant="ghost" size="sm" disabled={busy} onPress={() => void save(conflict.revision)} />
            <DialogButton title={NOTE_WORDS.theirs} variant="ghost" size="sm" disabled={busy} onPress={() => theirs(conflict)} />
          </View>
        </View>
      ) : null}
      {error ? <Text accessibilityRole="alert" style={[sheet.error, st.pad]}>{error}</Text> : null}
      {edit ? (
        <View style={st.page}>
          {emoji ? <Text style={st.emoji}>{emoji}</Text> : null}
          <TextInput style={st.title} editable={!busy} value={edit.title} onChangeText={(next) => setEdit({ ...edit, title: next })} placeholder={read.title || UNTITLED_NOTE} accessibilityLabel="Note name" placeholderTextColor={color.placeholder} />
          <TextInput style={st.body} multiline editable={!busy} autoFocus={!read.body} value={edit.body} onChangeText={(next) => setEdit({ ...edit, body: next })} accessibilityLabel={name} placeholderTextColor={color.placeholder} />
          <View style={st.buttons}>
            <Pressable accessibilityRole="button" accessibilityLabel="Add an image" accessibilityState={{ disabled: busy }} disabled={busy} onPress={() => void image()} hitSlop={space(2)} style={({ pressed }) => [st.icon, pressed && { backgroundColor: color.fill }]}>
              <FileImage className={ICON} />
            </Pressable>
            <View style={st.grow} />
            <DialogButton title="Cancel" variant="ghost" size="sm" disabled={busy} onPress={() => (setEdit(null), setConflict(null), setError(null))} />
            <DialogButton title="Done" size="sm" busy={busy} onPress={() => void save(read.revision)} />
          </View>
        </View>
      ) : (
        <View style={st.page}>
          <Text style={st.title}>{emoji ? `${emoji} ` : ""}{title || name}</Text>
          <NoteBody id={id} body={read.body} />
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
async function addImage(run: ReturnType<typeof forMac>["run"], id: string, note: string, onAdded: (markdown: string) => void) {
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
    keepImage(id, `${note}.images/${path}`, `data:${asset.mimeType};base64,${data}`);
    onAdded(written({ note, path, alt: stem, title: "" }));
  } catch {
    Alert.alert("Couldn't read this image");
  }
}

const st = StyleSheet.create({
  tab: { marginHorizontal: -space(5), backgroundColor: color.background, minHeight: space(60) },
  bar: { flexDirection: "row", alignItems: "center", minHeight: spacing.panelHeader, gap: space(1), paddingHorizontal: space(2), borderBottomWidth: 1, borderBottomColor: color.border },
  search: { ...text.sm, flex: 1, minHeight: spacing.controlSm, borderRadius: radius.control, backgroundColor: color.fill, paddingHorizontal: space(2.5), color: color.foreground },
  icon: { width: spacing.controlSm, height: spacing.controlSm, alignItems: "center", justifyContent: "center", borderRadius: radius.control },
  trigger: { flexDirection: "row", alignItems: "center", height: spacing.controlXs, gap: space(1), paddingHorizontal: space(1.5), borderRadius: radius.control },
  triggerText: { ...text.sm, color: color.mutedForeground },
  empty: { ...text.sm, color: color.quietForeground, paddingVertical: space(8), textAlign: "center" },
  line: { flexDirection: "row", alignItems: "center", gap: space(1) },
  grow: { flex: 1 },
  pad: { padding: space(4) },
  page: { padding: space(4), gap: space(3) },
  emoji: { fontSize: space(8), lineHeight: space(10) },
  title: { ...text.base, fontSize: space(6), lineHeight: space(8), fontWeight: fontWeight.semibold, color: color.foreground },
  body: { ...text.sm, minHeight: space(40), borderRadius: radius.control, backgroundColor: color.fill, paddingHorizontal: space(2.5), paddingVertical: space(2), color: color.foreground, textAlignVertical: "top" },
  image: { width: "100%", height: space(50), borderRadius: radius.surface },
  banner: { margin: space(2), gap: space(2), padding: space(3), borderRadius: radius.alert, backgroundColor: color.warningWash },
  buttons: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: space(1) },
});
