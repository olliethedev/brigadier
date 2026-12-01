// Comments to the agent on the Review tab's diff, as the desktop's review/comments.tsx [D1040]: tap a line, tap another
// to take in the lines between, write in the box under them, and the comment becomes a chip above the composer; it
// stays marked on the diff, with its delete, until it's sent.
import { useState } from "react";
import { SymbolView } from "expo-symbols";
import { Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native";
import { COMMENT_WORDS, type DiffComment } from "../../../app/shared/chips";
import { DialogButton } from "../Button";
import { color, radius, shadow, space, touch } from "../theme";
import { group } from "./group";

/** The desktop's max-w-110, within the screen: the diff scrolls sideways under it. */
const useWidth = () => Math.min(space(110), useWindowDimensions().width - space(8));

/** The box under the picked lines: Comment makes it a chip, kept open with why while the Mac refuses it; Cancel drops it. */
export function CommentBox({ start, end, initial, onText, onCancel, onSubmit }: { start: number; end: number; initial: string; onText: (text: string) => void; onCancel: () => void; onSubmit: (text: string) => Promise<string | null> }) {
  const [words, setWords] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = () => {
    setBusy(true);
    setError(null);
    void onSubmit(words.trim()).then((why) => (setBusy(false), setError(why)));
  };
  return (
    <View style={[st.box, { width: useWidth() }]}>
      <Text style={st.label}>{COMMENT_WORDS.box(start, end)}</Text>
      <TextInput
        style={[group.field, st.input]}
        multiline
        autoFocus
        editable={!busy}
        value={words}
        onChangeText={(next) => (setWords(next), onText(next))}
        accessibilityLabel={COMMENT_WORDS.box(start, end)}
        placeholderTextColor={color.placeholder}
      />
      {error ? <Text accessibilityRole="alert" style={st.error}>{error}</Text> : null}
      <View style={st.buttons}>
        <DialogButton title={COMMENT_WORDS.cancel} variant="secondary" size="lg" disabled={busy} onPress={onCancel} />
        <DialogButton title={COMMENT_WORDS.comment} size="lg" disabled={!words.trim()} busy={busy} onPress={submit} />
      </View>
    </View>
  );
}

/** A comment waiting to be sent, marked under its lines; delete takes it and its chip away. */
export function CommentNote({ comment, onRemove }: { comment: DiffComment; onRemove: () => void }) {
  return (
    <View style={[st.note, { width: useWidth() }]}>
      <SymbolView name="text.bubble" size={17} tintColor={color.mutedForeground} />
      <View style={st.words}>
        <Text style={st.label}>{COMMENT_WORDS.mine(comment.start, comment.end)}</Text>
        <Text style={st.text}>{comment.text}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={COMMENT_WORDS.delete} onPress={onRemove} hitSlop={(touch - space(5)) / 2} style={({ pressed }) => [st.delete, pressed && { backgroundColor: color.fillHover }]}>
        <SymbolView name="trash" size={15} tintColor={color.mutedForeground} />
      </Pressable>
    </View>
  );
}

const st = StyleSheet.create({
  // The desktop's popover card under the lines, rounded as iOS's, no ring.
  box: { margin: space(2), gap: space(2), padding: space(3), borderRadius: 12, backgroundColor: color.popover, boxShadow: shadow.overlay },
  label: { fontSize: 13, color: color.mutedForeground, paddingHorizontal: space(1) },
  input: { minHeight: space(20), textAlignVertical: "top" },
  error: { fontSize: 13, color: color.destructive, paddingHorizontal: space(1) },
  buttons: { flexDirection: "row", justifyContent: "flex-end", gap: space(2) },
  note: { flexDirection: "row", alignItems: "flex-start", margin: space(2), gap: space(2), paddingHorizontal: space(3), paddingVertical: space(2.5), borderRadius: 12, backgroundColor: color.fill },
  words: { flex: 1, minWidth: 0 },
  text: { fontSize: 15, color: color.foreground, paddingHorizontal: space(1) },
  // The desktop's icon-xs: rounded-sm size-5.
  delete: { width: space(5), height: space(5), alignItems: "center", justifyContent: "center", borderRadius: radius.sm },
});
