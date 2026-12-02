// Away from home's words for both apps: the relay's monthly meter and its pause (relay-wire rev 3), and Settings › Connections's.
import { macWord, thisMac } from "./files";

/** The relay's last `usage` for this computer: bytes this month (UTC), its ceiling (0: none), when the month ends (unix s), why phones are paused. */
/** How a phone reaches a computer now: the order it tries them in, the relay last [D11, D71]. */
export type Via = "wifi" | "tailscale" | "direct" | "relay";

export type Usage = { month: string; used: number; ceiling: number; until: number; paused: "ceiling" | "budget" | null };

const day = new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric", timeZone: "UTC" });
const mb = (bytes: number) => (bytes < 10e6 ? (bytes / 1e6).toFixed(1) : String(Math.round(bytes / 1e6)));

/** "Used 112 of 150 MB this month". */
export const used = (u: Usage) => (u.ceiling ? `Used ${mb(u.used)} of ${mb(u.ceiling)} MB this month` : `Used ${mb(u.used)} MB this month`);

/** From 80% of the ceiling until it is reached. */
export const nearly = (u: Usage) => u.ceiling > 0 && !u.paused && u.used >= 0.8 * u.ceiling;

/** The usage as it stands now: one from an earlier UTC month has reset, and its pause (ceiling or budget) with it. */
export function current(u: Usage, now = Date.now()): Usage {
  const d = new Date(now);
  const month = d.toISOString().slice(0, 7);
  if (u.month === month) return u;
  return { ...u, month, used: 0, paused: null, until: Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 1000 };
}

export const nearlyLine = (u: Usage) => `Away-from-home connections pause at ${mb(u.ceiling)} MB until ${day.format(u.until * 1000)}.`;

/**
 * The pause in the computer's words, or the phone's with the computer's `name`. `until`: unix s, 0 when the
 * relay's budget is spent for everyone.
 */
export function pausedLine(until: number, name?: string) {
  const when = until ? `until ${day.format(until * 1000)}` : "for everyone";
  const who = name ? `Away from home, ${name}'s connection is` : "Away-from-home connections are";
  return `${who} paused ${when}. On the same Wi-Fi it still works.`;
}

/**
 * A notification's words on the phone (relay-wire rev 4): its body by the sealed kind under the session's title, and
 * `fallback`, all Apple and the relay see and what iOS 16 shows. It names the Mac: macOS's wording, the default.
 */
export const pushWords = (mac = true) => ({ needs: "Needs you", done: "Done", failed: "Stopped with an error", fallback: `Your ${macWord(mac)} needs you` }) as const;

const here = (mac: boolean) => thisMac(mac).replace("This", "this");

/**
 * Settings › Connections's words: how a phone reaches this computer, and its phones [beat-competitors D128]. `mac`:
 * this computer is a Mac (D131: "this computer" elsewhere).
 */
export const REACH_WORDS = {
  connect: "Connect a phone",
  control: (mac = true) => `Control ${here(mac)}`,
  phones: "Phones",
  emptyTitle: (mac = true) => `Control ${here(mac)} from your phone`,
  emptyLine: "Pick up sessions, start new ones and answer your agents from anywhere.",
  // The status card's headline while a phone can reach it: from anywhere once the relay or Tailscale is on [D11].
  reachable: (anywhere: boolean, mac = true) => (anywhere ? `Your phones can reach ${here(mac)} anywhere` : `Your phones reach ${here(mac)} on the same Wi-Fi`),
  // Before any phone: what to do, in the words both apps use [D2].
  steps: (mac = true) => ["Get Brigadier on your iPhone.", `Join the same Wi-Fi as ${here(mac)}.`, "Click Connect a phone and scan the code."],
  offTitle: "Phones can't connect right now",
  offHint: "Turn on to let your phones in again",
  counted: (live: number, all: number) => `${live} connected now · ${all} allowed`,
  connectedNow: "Connected now",
  allow: "Allow phones to connect",
  remove: "Remove phone",
  powers: "Also allow",
  relayUse: "Relay use this month",
  notificationsLine: "When an agent needs you or finishes",
  scan: "Scan with your phone",
  scanLine: (mac = true) => `Open Brigadier on your iPhone, on the same Wi-Fi as ${here(mac)}, and point it at this code.`,
  isConnected: (phone: string) => `${phone} is connected`,
  connectedLine: "Pick up any session on it, start new ones and answer your agents.",
  off: (mac = true) => `Off. Phones can't reach ${here(mac)}.`,
  noNetwork: (mac = true) => `Not on a network: phones can't reach ${here(mac)}`,
  wifiOnly: "Reachable on this Wi-Fi only",
  viaRelay: "Reachable on this Wi-Fi and through Brigadier's relay",
  relayConnecting: "Reachable on this Wi-Fi, connecting to Brigadier's relay",
  relayPaused: "Reachable on this Wi-Fi only: Brigadier's relay is paused",
  relayDown: "Reachable on this Wi-Fi only: Brigadier's relay can't be reached",
  viaTailnet: "Reachable on this Wi-Fi and on your tailnet",
  tailscaleMissing: (mac = true) => `Reachable on this Wi-Fi only: Tailscale isn't on ${here(mac)}`,
  tailscaleOff: "Reachable on this Wi-Fi only: Tailscale isn't connected",
  // Away from home: two switches, both off the same Wi-Fi only; a phone takes Wi-Fi, then Tailscale, then the relay [D2, D11].
  away: "Away from home",
  awayLine: "Wi-Fi when you're home, the rest only when you're away. It switches by itself.",
  relay: "Brigadier relay",
  relayLine: "Free, 150 MB a month, encrypted end to end. Used only when your phone can't reach this computer directly.",
  tailscale: "Tailscale",
  tailscaleLine: "Your own private network, no limit. Used before the relay when your phone is on it too.",
  tailnetAt: (address: string) => `On your tailnet as ${address}. Used before the relay when your phone is on it too.`,
  // How a phone is connected now, on its tile and on the phone [D11].
  routeNames: { wifi: "Wi-Fi", tailscale: "Tailscale", direct: "Direct", relay: "Brigadier relay" } satisfies Record<Via, string>,
  via: (route: Via) =>
    `Connected ${route === "wifi" ? "on Wi-Fi" : route === "tailscale" ? "through Tailscale" : route === "direct" ? "directly" : "through Brigadier relay"}`,
  // After the first pairing, the relay is offered, not turned on [D18].
  awayAsk: "Use it away from home too?",
  awayAskLine: "At home your phone always uses Wi-Fi. Away, it goes through Brigadier's free relay (150 MB a month).",
  awayOn: "Turn on away from home",
  awayOff: "Only on this Wi-Fi",
  changeLater: "You can change this any time in Settings › Connections.",
  // The phone: how it is connected and where that changes, on the computer only [D18].
  connection: "Connection",
  nowOn: "Now",
  changeOn: (mac = true) => `It picks Wi-Fi when it can. To change the ways, open Settings › Connections on your ${macWord(mac)}.`,
  phoneSteps: (mac = true) => [`On your ${macWord(mac)}, open Brigadier › Settings › Connections.`, "Click Connect a phone.", "Scan the code it shows, or type it."],
  firstWifi: (mac = true) => `The first time, be on the same Wi-Fi as your ${macWord(mac)}.`,
  noTailscale: (mac = true) => `Tailscale isn't on ${here(mac)}. Install it here and on your phone, and sign in to the same tailnet on both.`,
  tailscaleSignIn: "Open Tailscale and sign in, here and on your phone, to the same tailnet.",
  getTailscale: "Get Tailscale",
  notLearned: (phone: string) => `Open Brigadier on ${phone} once on this Wi-Fi so it learns the way in from away.`,
  firewall: "Windows Firewall",
  firewallLine: "Phones on this Wi-Fi and on your tailnet can't reach this computer until you allow it once. Brigadier's relay works without it.",
  firewallAllow: "Allow",
  relayOnly: "Reachable through Brigadier's relay only: Windows Firewall keeps this Wi-Fi out",
  firewallBlocked: "Windows Firewall keeps phones out: allow it below",
  // Off macOS only: no same-network announce (Linux without Avahi), and no telling whether the owner is at the computer.
  unannounced: "This Wi-Fi isn't told this computer is here: pair with the QR code, or a typed code works only through Brigadier's relay.",
  pushAlways: "This computer can't tell whether you're at it, so they come even while you are.",
  can: (powers: readonly string[]) => (powers.length ? `Can also: ${powers.join(", ")}` : "Sessions only"),
} as const;
