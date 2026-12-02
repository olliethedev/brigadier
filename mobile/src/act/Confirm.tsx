import { useRef, useState } from "react";
import { Text, View } from "react-native";
import type { Frame } from "../../../app/shared/client";
import { DialogButton } from "../Button";
import { Sheet } from "../sheets/Sheet";
import { ErrorLine, s } from "../thread/rows/parts";
import { color } from "../theme";
import { macNow } from "../link";
import { signed } from "./act";

/**
 * The desktop's confirm dialog (components/confirm-dialog.tsx), only where the desktop asks too [phone-polish D21]: what
 * will happen, what it acts on in a grouped row, `confirm` full width over Cancel; then signed with no prompt. `onDone`
 * gets the Mac's reply, or null when cancelled here. iOS's sheet as tall as it holds [phone-polish D29].
 */
export function Confirm({ title, body, confirm = "Confirm", destructive, shown, args, mac, onDone }: {
  title: string;
  body?: string;
  confirm?: string;
  /** Its action deletes or removes something: red. */
  destructive?: boolean;
  /** Shown whole and as is: the `!` line, the resolved path, or the answer. */
  shown: string;
  /** Several commands: signed in turn, stopping at the first that fails; `onDone` gets its reply and its index. */
  args: string[] | string[][];
  /** The Mac it was asked on: on any other, nothing is signed or sent. */
  mac?: string;
  onDone: (reply: Frame | null, at?: number) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Taps before the spinner shows don't start a second signature.
  const going = useRef(false);
  // Of several, how many went: a try again after a refusal goes on from there.
  const done = useRef(0);
  async function go() {
    if (going.current) return;
    going.current = true;
    setBusy(true);
    setError(null);
    const all = (typeof args[0] === "string" ? [args] : args) as string[][];
    let reply: Frame = { ok: true };
    for (; done.current < all.length; done.current++) {
      reply = mac !== undefined && macNow() !== mac ? { ok: false, error: "closed" } : await signed(all[done.current]!);
      if (!reply.ok) break;
    }
    going.current = false;
    setBusy(false);
    // Nothing was sent: the sheet stays, so the user can try again or cancel.
    if (reply.error === "notSigned") return setError(String(reply.message));
    onDone(reply, Math.min(done.current, all.length - 1));
  }
  // A switch's "<its label>: On" only says the title again; several lines are a command, kept in code.
  const repeats = shown.toLowerCase().startsWith(title.replace(/\?$/, "").toLowerCase());
  const code = shown.includes("\n");
  return (
    <Sheet
      fit
      title={title}
      description={body}
      onClose={() => !busy && onDone(null)}
      footer={
        <>
          <DialogButton title="Cancel" variant="secondary" size="lg" disabled={busy} onPress={() => onDone(null)} />
          <DialogButton title={confirm} variant={destructive ? "destructive" : "default"} size="lg" busy={busy} onPress={go} />
        </>
      }
    >
      {repeats ? null : (
        <View style={{ borderRadius: 26, backgroundColor: color.popover, paddingHorizontal: 16, paddingVertical: 14 }}>
          <Text selectable style={code ? s.code : { fontSize: 17, color: color.foreground }}>{shown}</Text>
        </View>
      )}
      <ErrorLine error={error} xs />
    </Sheet>
  );
}
