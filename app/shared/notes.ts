// A project's notes as both apps show them [D913 D921]: a note as `note list` gives it, its `# ` line's emoji and
// title, its images' Markdown form (the form Rust reads too, crates/core/src/message/notes.rs), and their words.

/** A note as `note list` gives it: its name as shown and whole (what a rename starts from), its `# ` line, the line under the name, and the line a search matched. */
export type Listed = { id: string; title: string; name: string; head: string; preview: string; at: number; pinned: boolean; match: string | null };

/** What a note with nothing written yet is called, by its tab and the New tab. */
export const UNTITLED_NOTE = "Untitled note";

export const EMOJI = [
  "📝", "📄", "📌", "📎", "📚", "📖", "🗒️", "🗂️",
  "💡", "✅", "☑️", "⭐", "🔥", "🚀", "🎯", "🏁",
  "🐛", "🔧", "🛠️", "⚙️", "🧪", "🧭", "🧩", "🔒",
  "📈", "📊", "🗓️", "⏰", "💬", "❓", "❗", "⚠️",
  "🎨", "🖼️", "🎵", "🌱", "🌍", "🏠", "❤️", "🙂",
];

/** A note's `# ` line as its emoji (one of the picker's, before a space) and its title. */
export function splitHead(head: string): { emoji: string | null; title: string } {
  const emoji = EMOJI.find((each) => head === each || head.startsWith(`${each} `)) ?? null;
  return { emoji, title: emoji ? head.slice(emoji.length).trim() : head };
}
export const headOf = (content: { emoji: string | null; title: string }) => [content.emoji, content.title].filter(Boolean).join(" ");

/** An image in a note's Markdown, `![alt](<note>.images/<path>)`: `path` as written, in `<>` where it holds spaces, `title` with its space and quotes. */
export type Picture = { note: string; path: string; alt: string; title: string };

export const decoded = (path: string) => {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
};
export const written = ({ note, path, alt, title }: Picture) => {
  const to = `${note}.images/${path}`;
  return `![${alt.replace(/[\\[\]]/g, "\\$&")}](${/[\s()]/.test(path) ? `<${to}>` : to}${title})`;
};

const NOTE = /(?:\.\/)?([A-Za-z0-9_][A-Za-z0-9_-]{0,127})\.images\//.source;
const KIND = /\.(?:png|jpe?g|gif|webp)/.source;
/** A note's image in its Markdown: [, alt, plain note, plain path, angled note, angled path, title]. */
export const NOTE_IMAGE = new RegExp(`(?<!\\\\)!\\[((?:\\\\.|[^[\\]\\\\])*)\\]\\((?:${NOTE}([^()<>.\\s/\\\\][^()\\s/\\\\]*${KIND})|<${NOTE}([^.<>/\\\\][^<>/\\\\]*${KIND})>)(\\s+"[^"()]*")?\\)`, "i");
/** A match of NOTE_IMAGE as the picture it names. */
export const pictureOf = ([, alt = "", plain, plainPath, angled = "", angledPath = "", title = ""]: string[]): Picture => ({ note: plain ?? angled, path: plainPath ?? angledPath, title, alt: alt.replace(/\\([^\w\s])/g, "$1") });

/** The image kinds a note takes, by type, as their extension. */
export const NOTE_KINDS: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };

/** A name of its own in the note's folder, after the file's, plain in a path and in Markdown. */
export const nameFor = (name: string, extension: string) =>
  `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "image"}-${crypto.randomUUID().slice(0, 8)}.${extension}`;

export const NOTE_WORDS = {
  search: "Search notes",
  new: "New note",
  none: "No notes yet.",
  noMatch: "No notes match.",
  save: "Save as note",
  chat: "Chat about this note",
  deleteTitle: "Delete this note?",
  /** After the note's name, in quotes. */
  deleted: "is removed with its chat. This can't be undone.",
  conflict: "This note changed elsewhere. Which version do you want to keep?",
  mine: "Keep mine",
  theirs: "Use theirs",
  both: "Keep both",
  unsaved: (error: string) => `Your last changes aren't saved yet: ${error}. They're kept here and saved with your next edit.`,
  kinds: "Notes take PNG, JPEG, GIF and WebP images.",
};
