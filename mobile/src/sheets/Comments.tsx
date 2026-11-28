// Comments to the agent on the Review tab's diff, as the desktop's review/comments.tsx [D1040]: tap a line, tap another
// to take in the lines between, write in the box under them, and the comment becomes a chip above the composer; it
// stays marked on the diff, with its delete, until it's sent.
import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native";
import { COMMENT_WORDS, type DiffComment } from "../../../app/shared/chips";
import { Comment, Trash } from "../../../app/ui/src/icons";
import { DialogButton } from "../Button";
import { color, radius, shadow, space, text, touch } from "../theme";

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
        style={st.input}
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
        <DialogButton title={COMMENT_WORDS.cancel} variant="ghost" size="sm" disabled={busy} onPress={onCancel} />
        <DialogButton title={COMMENT_WORDS.comment} size="sm" disabled={!words.trim()} busy={busy} onPress={submit} />
      </View>
    </View>
  );
}

/** A comment waiting to be sent, marked under its lines; delete takes it and its chip away. */
export function CommentNote({ comment, onRemove }: { comment: DiffComment; onRemove: () => void }) {
  return (
    <View style={[st.note, { width: useWidth() }]}>
      <Comment className="size-icon-sm text-muted-foreground" />
      <View style={st.words}>
        <Text style={st.label}>{COMMENT_WORDS.mine(comment.start, comment.end)}</Text>
        <Text style={st.text}>{comment.text}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={COMMENT_WORDS.delete} onPress={onRemove} hitSlop={(touch - space(5)) / 2} style={({ pressed }) => [st.delete, pressed && { backgroundColor: color.fillHover }]}>
        <Trash className="size-icon-xs text-muted-foreground" />
      </Pressable>
    </View>
  );
}

const st = StyleSheet.create({
  // m-2 flex-col gap-2 rounded-overlay bg-popover p-2 shadow-overlay ring ring-border.
  box: { margin: space(2), gap: space(2), padding: space(2), borderRadius: radius.overlay, backgroundColor: color.popover, boxShadow: shadow.overlay, borderWidth: 1, borderColor: color.border },
  label: { ...text.xs, color: color.mutedForeground, paddingHorizontal: space(1) },
  // min-h-14 rounded-control bg-fill px-2.5 py-1.5 text-sm.
  input: { ...text.sm, minHeight: space(14), borderRadius: radius.control, backgroundColor: color.fill, paddingHorizontal: space(2.5), paddingVertical: space(1.5), color: color.foreground, textAlignVertical: "top" },
  error: { ...text.xs, color: color.destructive, paddingHorizontal: space(1) },
  buttons: { flexDirection: "row", justifyContent: "flex-end", gap: space(1) },
  // m-2 flex items-start gap-2 rounded-control bg-fill px-2.5 py-2 text-sm.
  note: { flexDirection: "row", alignItems: "flex-start", margin: space(2), gap: space(2), paddingHorizontal: space(2.5), paddingVertical: space(2), borderRadius: radius.control, backgroundColor: color.fill },
  words: { flex: 1, minWidth: 0 },
  text: { ...text.sm, color: color.foreground, paddingHorizontal: space(1) },
  // The desktop's icon-xs: rounded-sm size-5.
  delete: { width: space(5), height: space(5), alignItems: "center", justifyContent: "center", borderRadius: radius.sm },
});
