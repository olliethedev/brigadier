// The app's settings as Rust keeps them (`settings`), and Settings › General's and Configuration's words both apps say:
// the desktop's (settings/) and the phone's (mobile/src/settings) [D71, D2004, D103].

/** The app's settings as Rust keeps them, each with Rust's default [D71, D2004]. */
export type Settings = {
  follow_up: "queue" | "steer";
  default_level: "ask" | "auto" | "full";
  notify_finished: "background" | "always" | "never";
  notify_needs_you: boolean;
  sound: boolean;
  /** What the last notice did: none sent yet, went through, or macOS refused it [D2024]. */
  notices: "unasked" | "sent" | "blocked";
  awake: "off" | "work" | "always";
  /** Keeping awake holds with the lid closed too [D333]. */
  awake_lid: boolean;
  /** A chat at its usage limit carries on by itself at the reset, outside a night; on unless turned off [C34, C54]. */
  carry_on: boolean;
  /** How many workers a family runs at once: a number, as Rust keeps it [D3001, D3007]. */
  workers: string;
  /** Each agent's own memory in sessions, off unless turned on; workers never [D2049]. */
  memory: boolean;
  /** Where web links and local dev URLs open: Brigadier's browser or the default one (Settings › Browser) [D507]. */
  web_links_in: "brigadier" | "system";
  local_links_in: "brigadier" | "system";
  /** An agent cursor shows where computer use acts; on unless turned off [D956]. */
  computer_cursor: boolean;
  /** Computer use leaves a browser's web pages to Brigadier's browser, unless the user names theirs; on unless turned off [D2032]. */
  computer_web: boolean;
  /** The thread's column centred or the pane's full width, and its messages in bubbles or stacked [D914, D915]. */
  thread_width: "centered" | "full";
  message_layout: "bubbles" | "stacked";
  /** The models starred in the model picker, as `<agent>/<id>`. */
  models_starred: string[];
};

/** General's rows both apps show (the old app's words). */
export const GENERAL_WORDS = {
  followUp: { label: "Follow-up behaviour", description: "What a message sent while an agent works does", section: "Composer" },
  notifyFinished: { label: "Notify when a session finishes", description: "A notification when a chat or session is done", section: "Notifications" },
  needsYou: { label: "When something needs you", description: "Approvals and questions waiting for your answer", section: "Notifications" },
  keepAwake: { label: "Keep the computer awake", description: "Whether this computer may sleep while Brigadier is open", section: "Power" },
  lidClosed: { label: "Keep going with the lid closed", description: "Applied whenever the computer is kept awake", section: "Power" },
} as const;

export const KEEP_AWAKE: readonly { value: Settings["awake"]; label: string; hint: string }[] = [
  { value: "off", label: "Off", hint: "The computer sleeps as it normally would" },
  { value: "work", label: "While agents work", hint: "The screen stays on and the computer doesn't sleep while an agent is working" },
  { value: "always", label: "Always", hint: "The screen stays on and the computer doesn't sleep until you turn this off" },
];

export const NOTIFY_FINISHED: readonly { value: Settings["notify_finished"]; label: string; hint: string }[] = [
  { value: "background", label: "In the background", hint: "Only while Brigadier isn't the app in front" },
  { value: "always", label: "Always", hint: "Also while you're in Brigadier" },
  { value: "never", label: "Never", hint: "No notification when work is done" },
];

export const FOLLOW_UPS = [
  { value: "queue", label: "Queue" },
  { value: "steer", label: "Steer" },
] as const;

/** Configuration's rows both apps show; its levels' are `LEVEL_WORDS`'. The workers' description is proposed [D3029]. */
export const CONFIGURATION_WORDS = {
  permission: { label: "Default permission level", description: "Choose how much new sessions may do without asking" },
  workers: { label: "Workers at once", description: "How many workers a session and its workers may run at the same time", section: "Workers" },
  // Proposed words [D2049, D466].
  memory: {
    label: "Agents’ own memory",
    description: "Let each agent keep its own notes between sessions. Workers never do. A running session picks it up the next time its agent starts.",
    section: "Agents",
  },
} as const;

/** Configuration's page line. */
export const CONFIGURATION_LINE = "Choose how Brigadier works on your tasks. A project you haven’t trusted still starts on Ask.";

/** The numbers Workers at once offers; Rust refuses any other [D3001]. */
export const WORKER_COUNTS = Array.from({ length: 12 }, (_, at) => ({ value: String(at + 1), label: String(at + 1) }));

/** How the lid stands, as Rust reads it: no rule yet, battery too low, sleep off now (Brigadier's or another app's), ready [D333], or no hold on this system. */
export type LidState = "setup" | "low" | "on" | "ready" | "unsupported";

/** What the lid switch does, as it stands now: the old app's words. */
export function lidHint(settings: Settings, state: { state?: LidState; settingUp?: boolean }): string {
  if (state.settingUp) return "Waiting for the administrator password…";
  if (settings.awake === "off") return "Takes effect once keeping awake is on";
  if (state.state === "setup") return "Asks for your administrator password once";
  if (state.state === "low" && settings.awake_lid) return "The battery is low, so closing the lid sleeps the computer; plug it in";
  if (state.state === "on" && settings.awake_lid) return "Sleep is off, even with the lid closed; keep it plugged in";
  return "Applied whenever the computer is kept awake; best plugged in";
}

/** Git's rows, for the page and for Settings search. */
export const GIT_ROWS = {
  writer: { label: "Write with", description: "The model that writes a pull request’s title and message, and its commit’s, when you leave them empty" },
} as const;
