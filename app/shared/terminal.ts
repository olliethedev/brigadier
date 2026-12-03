// A terminal tab as both apps show it (the desktop's terminal/terminal.tsx, the phone's sheets/Terminal.tsx): its
// words, the 16 colours' theme tokens, and the base64 bytes the daemon streams.

export const TERMINAL_WORDS = {
  name: "Terminal",
  starting: "Starting…",
  ended: "The terminal ended",
  restart: "Restart",
  gone: "Session not found",
  new: "New terminal",
  none: "No terminal in this session yet.",
  close: "Close terminal",
};

/** The 16 colours' tokens: ansi-<name> and ansi-bright-<name>. */
export const ANSI = ["ansi-black", "ansi-red", "ansi-green", "ansi-yellow", "ansi-blue", "ansi-magenta", "ansi-cyan", "ansi-white"];

export const bytesOf = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
