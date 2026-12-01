import { useRef, useState } from "react";
import { Text } from "react-native";
import type { Frame } from "../../../app/shared/client";
import { DialogButton } from "../Button";
import { Sheet } from "../sheets/Sheet";
import { Box, ErrorLine, s } from "../thread/rows/parts";
import { macNow } from "../link";
import { signed } from "./act";

/**
 * The desktop's confirm dialog (components/confirm-dialog.tsx), only where the desktop asks too [phone-polish D21]: what
 * will happen, the exact command whole in a code box, Cancel and `confirm`; then signed with no prompt. `onDone` gets
 * the Mac's reply, or null when cancelled here.
 */
export function Confirm({ title, body, confirm = "Confirm", shown, args, mac, onDone }: {
  title: string;
  body?: string;
  confirm?: string;
  /** Shown whole and as is: the `!` line, the resolved path, or the answer. */
  shown: string;
  args: string[];
  /** The Mac it was asked on: on any other, nothing is signed or sent. */
  mac?: string;
  onDone: (reply: Frame | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Taps before the spinner shows don't start a second signature.
  const going = useRef(false);
  async function go() {
    if (going.current) return;
    going.current = true;
    setBusy(true);
    setError(null);
    const reply = mac !== undefined && macNow() !== mac ? { ok: false, error: "closed" } : await signed(args);
    going.current = false;
    setBusy(false);
    // Nothing was sent: the sheet stays, so the user can try again or cancel.
    if (reply.error === "notSigned") return setError(String(reply.message));
    onDone(reply);
  }
  return (
    <Sheet
      title={title}
      description={body}
      onClose={() => !busy && onDone(null)}
      footer={
        <>
          <DialogButton title="Cancel" variant="ghost" disabled={busy} onPress={() => onDone(null)} />
          <DialogButton title={confirm} busy={busy} onPress={go} />
        </>
      }
    >
      <Box>
        <Text selectable style={s.code}>{shown}</Text>
      </Box>
      <ErrorLine error={error} xs />
    </Sheet>
  );
}
