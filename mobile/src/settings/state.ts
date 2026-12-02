// The Mac's Settings and accounts on the phone, power (d) (D57, crates/daemon/src/remote/settings.rs): reads go as they
// are while the Mac has the power on for this iPhone; every change is signed by this iPhone's key over the exact command,
// with no prompt. And the one setting the composer needs with the power off too: Queue or Steer.
import type { FollowUp } from "../../../app/shared/draft";
import type { Runner } from "../../../app/shared/session/run";
import type { Settings } from "../../../app/shared/settings";
import { store } from "../../../app/shared/store";
import { macNow } from "../link";
import type { Power } from "../powers/powers";

/** Queue or Steer, the Mac's Follow-up behaviour (Settings › General), as its composer reads it [D188]. */
export const followUp = store<FollowUp>("queue");

/** The Mac answers it with Settings and accounts off too, that one setting alone (remote/bridge.rs). */
export const loadFollowUp = (run: Runner) => run(["settings"]).then((reply) => reply.follow_up && followUp.set(reply.follow_up === "steer" ? "steer" : "queue"));

/** Each computer's settings as it last gave them, so its pages open on them while it's asked again [D87]. */
const keptBy = new Map<string, Settings>();
export const keptOf = (pk: string) => keptBy.get(pk) ?? null;

/** The Mac's settings as its last reply gave them, once read. */
export const settings = store<Settings | null>(null);

/** A reply that holds the whole of Settings (`settings`, and each change of one) keeps it, Follow-up included. */
export function kept(reply: Record<string, any>) {
  if (!reply.ok || typeof reply.follow_up !== "string") return;
  keptBy.set(macNow(), reply as Settings);
  settings.set(reply as Settings);
  followUp.set(reply.follow_up === "steer" ? "steer" : "queue");
}

/** The sheet before a change: what it is, its value whole, the command it signs. */
export const change = (what: string, value: string, args: string[], body = `It changes on your computer at once.`): Power => ({
  title: `Change this on your computer?`,
  body,
  shown: `${what}: ${value}`,
  args,
});

/** Two minutes of a sign-in or install on the Mac, read again this often while it runs, as the desktop's. */
export const RECHECK_MS = 2000;
