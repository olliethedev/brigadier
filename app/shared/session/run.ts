import { maskEmails } from "../accounts";

/** Runs a `brigadier` command on the Mac and answers with its reply, a refusal included; each app passes its own. */
export type Runner = (args: string[]) => Promise<Record<string, any>>;

// An account's email in Rust's words is half hidden [D133].
export const failure = (reply: Record<string, any>) => (reply.error === "disconnected" ? "Brigadier isn't running" : maskEmails(plain(String(reply.message ?? reply.error ?? "Refused"))));

/** A raw OS error said for people, the raw text kept on the line below for the notice's chevron [D83]. ENOSPC 28, EDQUOT 69. */
export const plain = (raw: string) => (/\(os error (28|69)\)|No space left on device/.test(raw) ? `${DISK_FULL}\n${raw}` : raw);
export const DISK_FULL = "Your disk is full, so Brigadier couldn’t save this. Free some space and try again.";
