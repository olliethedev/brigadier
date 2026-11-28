// The powers (D57, crates/daemon/src/remote/powers.rs): what the Face ID sheet shows for each, and the Mac's words when it refuses.
import { failure } from "../../../app/shared/session/run";
import { isMac } from "../pair/pair";
import { macWord } from "../../../app/shared/files";

/** A `<Confirm>` sheet's words and the exact command it signs. */
export type Power = { title: string; body?: string; shown: string; args: string[] };

/** The Mac's refusal in its own words ("Needs Face ID", "Turned off for this iPhone on your Mac", …). */
export const refusal = (reply: Record<string, any>) => (reply.error === "closed" && !reply.message ? `Not connected to your ${macWord(isMac())}` : failure(reply));

/** A `!` command through the session's queue: at once between turns, else in its turn; only ever with these flags. */
export const shellPower = (id: string, line: string, qid: string, slot?: number): Power => ({
  title: `Run this command on your ${macWord(isMac())}?`,
  body: "It runs in this session's folder, exactly as shown.",
  shown: line,
  args: ["queue", id, "add", line, "--qid", qid, "--shell", ...(slot === undefined ? [] : ["--at", String(slot)])],
});

/**
 * Typing into one of the session's terminal tabs (power (a)): one Face ID for as long as the phone stays in it. Its
 * shell started at the phone's size if it isn't running; a new tab (`fresh`) made first, behind the Mac's front tab,
 * and its shell then started under the same grant. `folder`: where it works, as the Mac said.
 */
export const terminalPower = (id: string, tab: string, name: string, folder: string, size: { cols: number; rows: number }, fresh = false): Power => ({
  title: fresh ? "Open a terminal and type into it?" : "Type into this terminal?",
  body: `What you type runs on your ${macWord(isMac())} as you, until you leave the terminal.`,
  shown: `${name} in ${folder}`,
  args: fresh ? ["tabs", id, "open", tab, "terminal", "--behind"] : terminalStart(id, tab, size),
});
export const terminalStart = (id: string, tab: string, size: { cols: number; rows: number }) => ["terminal", id, "start", tab, String(size.cols), String(size.rows)];

/** What waits in the queue goes on while the command keeps running. */
export const backgroundPower = (id: string, cmd: string, line: string): Power => ({
  title: "Run in background?",
  body: "What waits in the queue goes on while this keeps running.",
  shown: line || cmd,
  args: ["queue", id, "background", cmd],
});
