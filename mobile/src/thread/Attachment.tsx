// A file that isn't an image, opened as the desktop opens it in its attachment tab (shell/attachment-tab.tsx): its text
// read only, or, for one with no text to show (a PDF, an archive), iOS's QuickLook over it as it comes, as the desktop
// shows a PDF in its viewer [D146], and its name and kind with Open and Share, so iOS can preview, keep or send it. Its
// bytes come as an image's do, through `attachment` (crates/daemon/src/remote/files.rs).
import { useEffect, useRef, useState } from "react";
import Link from "../../modules/link";
import { ActivityIndicator, Share, StyleSheet, Text } from "react-native";
import { baseName, kindOf } from "../../../app/shared/session/composer";
import { DialogButton } from "../Button";
import { Sheet } from "../sheets/Sheet";
import { color, space } from "../theme";
import { CodeBlock } from "./Code";
import { asFile, imageUri } from "./Image";

/** How much text is shown, so a long log doesn't stall the sheet. */
const MOST = 256 << 10;

type Read = { text: string; cut: boolean } | { uri: string } | { error: string } | null;

/** The sheet of sent or attached file `id` of `owner`'s (the open thread's session, or this phone's own unsent one). */
export function AttachmentSheet({ owner, file, onClose }: { owner: string; file: { id: string; name: string; mime: string }; onClose: () => void }) {
  const [read, setRead] = useState<Read>(null);
  useEffect(() => {
    let live = true;
    void (async (): Promise<Read> => {
      const uri = await imageUri(owner, file.id, file.mime || "application/octet-stream");
      if (!uri) return { error: "Couldn't read this file from your computer." };
      if (file.mime === "application/pdf" || file.mime.startsWith("image/")) return { uri };
      let text = "";
      await asFile(uri, async (f) => void (text = await f.text()), `read-${Date.now()}`);
      // A NUL among its first bytes: not text.
      return text.slice(0, 8192).includes("\u0000") ? { uri } : { text: text.slice(0, MOST), cut: text.length > MOST };
    })()
      .catch((e: any) => ({ error: String(e?.message ?? e) }))
      .then((next) => live && setRead(next));
    return () => void (live = false);
  }, [owner, file.id]);
  const name = baseName(file.name);
  // Its copy on the phone lasts only while QuickLook shows it.
  const preview = (uri: string) => asFile(uri, (f) => Link.preview!(f.uri), name).catch(() => undefined);
  const shown = useRef(false);
  useEffect(() => {
    if (!read || !("uri" in read) || !Link.preview || file.mime.startsWith("image/") || shown.current) return;
    shown.current = true;
    void preview(read.uri);
  }, [read]);
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : "";
  return (
    <Sheet title={name} description={kindOf(file.name, file.mime)} onClose={onClose}>
      {read === null ? (
        <ActivityIndicator color={color.mutedForeground} />
      ) : "error" in read ? (
        <Text accessibilityRole="alert" style={st.error}>{read.error}</Text>
      ) : "text" in read ? (
        <>
          <CodeBlock code={read.text.replace(/\n$/, "")} language={ext} keep={`attachment:${owner}:${file.id}`} live={false} />
          {read.cut ? <Text style={st.note}>Showing its first 256 KB.</Text> : null}
        </>
      ) : (
        <>
          {Link.preview ? <DialogButton title="Open" onPress={() => void preview(read.uri)} /> : null}
          <DialogButton title="Share…" variant="secondary" onPress={() => void asFile(read.uri, (f) => Share.share({ url: f.uri }), name).catch(() => undefined)} />
        </>
      )}
    </Sheet>
  );
}

const st = StyleSheet.create({
  error: { fontSize: 15, color: color.destructive },
  note: { fontSize: 13, color: color.mutedForeground, paddingTop: space(2) },
});
