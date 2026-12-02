import type { Freshness } from "./update";

/**
 * What the checkout really is, from Rust (2.37) [D1187]: its folder gone (and whether Restore can bring it back), a
 * detached HEAD's short id, the branch it's on against the one the session's record holds, and the base's freshness.
 */
export type Truth = { missing: boolean; freed?: boolean; restorable: boolean; branch: string | null; head: string | null; detached: string | null; recordedBranch: string | null; mismatch: boolean; recordedExists: boolean; base: Freshness | null };

export type Branch = { name: string; remote: boolean; atMs: number; author: string; subject: string };
