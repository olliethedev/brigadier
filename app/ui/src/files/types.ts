// What Files and the file viewer show: the shapes Rust sends [D1002]. Data only.
import type { FileList } from "../../../shared/files";

export type { ChangeMarks, FileList, FolderEntry } from "../../../shared/files";

/** The tree's listing: still coming, failed, or listed [D30]. */
export type Listing = { state: "loading" } | { state: "failed"; error: string } | { state: "listed"; list: FileList };

/** A file read from the checkout: `text` null for a binary one, cut short past the size cap. */
export type CheckoutFile = { size: number; text: string | null; truncated: boolean; /** git ignores it. */ ignored?: boolean };

/** A file tab's read: loading, read, gone ("deleted or moved", or never in this session's copy), or failed. */
export type FileRead =
  | { state: "loading" }
  | { state: "read"; file: CheckoutFile }
  | { state: "gone"; carried: boolean }
  | { state: "failed"; error: string };
