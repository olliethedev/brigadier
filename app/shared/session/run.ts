import { maskEmails } from "../accounts";

/** Runs a `brigadier` command on the Mac and answers with its reply, a refusal included; each app passes its own. */
export type Runner = (args: string[]) => Promise<Record<string, any>>;

// An account's email in Rust's words is half hidden [D133].
export const failure = (reply: Record<string, any>) => (reply.error === "disconnected" ? "Brigadier isn't running" : maskEmails(String(reply.message ?? reply.error ?? "Refused")));
