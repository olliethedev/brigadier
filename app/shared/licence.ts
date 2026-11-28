// Brigadier Relay's licence, on the computer only: the phone never shows a licence or a purchase [beat-competitors D90].

import { thisMac } from "./files";

/** The relay's `licence` for this computer (`remote status`'s relay): its state, computers on the key, why the last change didn't take. */
export type Licence = { state: "none" | "active" | "past_due" | "expired"; used: number; of: number; error?: "off" | "full" | "refused" | "unreachable" | "limited" };

export const LICENCE_WORDS = {
  label: "Brigadier Relay",
  none: "Unlimited away-from-home use with a licence key",
  active: "Unlimited",
  past_due: "Unlimited · the last payment didn't go through",
  expired: "Brigadier Relay has ended. The monthly limit is back.",
  used: (l: Licence, mac?: boolean) => `${l.used > 1 ? `${thisMac(mac)} and ${l.used - 1} more` : `${thisMac(mac)} only`} · ${l.used} of ${l.of} computers`,
  field: "Licence key",
  enter: "Enter licence key",
  remove: "Remove",
  errors: {
    off: "This relay doesn't take licence keys yet",
    full: (l: Licence) => `This key is already on ${l.of} computers. Remove it from one of them first.`,
    refused: "That key isn't a Brigadier Relay key, or it has ended",
    unreachable: "Couldn't check the key just now. Try again later.",
    limited: "Too many keys tried. Try again in an hour.",
  },
} as const;

export const licenceError = (l: Licence) => (l.error === "full" ? LICENCE_WORDS.errors.full(l) : l.error ? LICENCE_WORDS.errors[l.error] : null);
