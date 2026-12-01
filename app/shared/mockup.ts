// A mockup as Rust keeps it, one record from its offer on [D2055, D2056, mockup-rebuild D7]: the rounds, each
// with its named variants, the pick, the real screen it was built into, and every session that shows it.

/** A note at a point of one variant, as fractions of its frame's width and height. */
export type MockupNote = { id: string; variant: string; x: number; y: number; text: string };

/** The notes not sent yet: the pinned ones and the one for all variants (proposed, w13), and the round they're on, 1-based. */
export type Notes = { pins: MockupNote[]; all: string; round?: number };

/** Where a mockup stands: Rust's one status [mockup-rebuild D7], which only Rust sets. */
export type Status =
  | { kind: "offered" }
  | { kind: "skipped" }
  | { kind: "starting" }
  | { kind: "drawing"; round: number }
  | { kind: "ready"; round: number }
  | { kind: "waitingNotes"; round: number }
  | { kind: "building"; pick: string }
  | { kind: "reviewing" }
  | { kind: "built"; real: string | null }
  | { kind: "stopped"; why: string }
  | { kind: "failed"; why: string }
  | { kind: "ended" };

/** A variant's sub-tab state: dim, a spinner, a dot, a red dot. */
export type VariantState = "waiting" | "drawing" | "ready" | "failed";

/** One variant of a round, a slot from its start, named once drawn: its live fixture page and its screenshot [D2059]. */
export type Variant = {
  letter: string;
  name: string;
  why?: string | null;
  url?: string | null;
  shot?: string | null;
  state?: VariantState;
  /** Brigadier's own check of its page (M3). */
  checked?: { ok: boolean; errors: string[]; shot: string | null; at: number } | null;
  /** Its frame now, apart from the check (M3). */
  live?: { state: string; error: string | null; at: number } | null;
  dismissed?: boolean;
  /** Reported, Brigadier's check of it not in yet. */
  pending?: boolean;
  /** Its failed checks since it was asked for; past 2 fixes it stays failed (Rust's `FIXES`). */
  tries?: number;
};

/** A round: its variants, the variant it was drawn from, and the notes sent on it, which start the next. */
type Round = { n: number; from?: { round: number; letter: string } | null; variants: Variant[]; sent: MockupNote[]; all?: string; asked?: boolean | null };

/** A mockup's one record, as Rust keeps it in its lead's folder and pushes it with each thread that shows it [mockup-rebuild D7]. */
export type Mockup = {
  id: string;
  /** The session it was offered in. */
  lead: string;
  title: string;
  what: string;
  /** How many variants a round draws: 3 or 1 [D2067]. */
  count: number;
  worker: string | null;
  status: Status;
  rounds: Round[];
  /** The notes not sent yet, kept by Rust so they survive closing the tab [D2055]. */
  draft?: Notes | null;
  /** The step its worker said it's on (`--doing`), and the round it said it on; cleared by a send or Use. */
  doing?: { text: string; round: number } | null;
  /** The variant the user picked with Use, and its round. */
  pick?: { round: number; letter: string; at: number } | null;
  /** The real screen it was wired into, once it is [D2069]. */
  real?: string | null;
  review?: { state: string; reviewer: string | null; page: { url: string | null; id: string | null; driver: "agent" | "user" } | null; findings: number; fixed: number; rejected: number } | null;
  server?: { url: string | null; alive: boolean } | null;
  /** When it last had news for the user (ms): a round drawn or the pick built [D560]. */
  news: number;
  /** Every session that shows it, and the news it last saw there. */
  sessions: { id: string; role: "lead" | "reuse"; seen: number }[];
  cards: { id: string; kind: "offer" | "pick"; round: number | null; session: string; answered: string | null }[];
  /** Written by the tab-group build (a variant worker's record, no rounds): nothing here reads it [D2066]. */
  older?: boolean;
};

/** Rust's reply as a mockup: an older build's record stopped, drawn nothing, said to be from that build. */
export const mockupOf = (reply: Partial<Mockup>): Mockup =>
  Array.isArray(reply.rounds)
    ? (reply as Mockup)
    : { id: "", lead: "", what: "", worker: null, title: reply.title ?? "", count: 0, rounds: [], status: { kind: "stopped", why: "" }, news: 0, sessions: [], cards: [], older: true };

/** A live frame's page: loading, or it didn't load. Shown otherwise. */
export type Load = "loading" | "failed";

/** A round's variants by letter. */
export const slots = (_mockup: Mockup, round: Round): Variant[] => round.variants;

/** Whether a variant is in: Rust's state, ready once Brigadier's check of its page passed. */
export const drawn = (variant: Variant) => variant.state === "ready";

/** Its picture: Brigadier's own, from its check, else the worker's. */
export const pictureOf = (variant: Variant) => variant.checked?.shot ?? variant.shot ?? null;

/** Failed for good: its 2 fixes are over, so the round goes on without it, with Ask again [flow 17]. */
export const over = (variant: Variant) => variant.state === "failed" && (variant.tries ?? 0) > 2;

/** Round `round` is the one its worker draws now. */
export const drawingNow = (mockup: Mockup, round: Round | undefined) => Boolean(round && round === mockup.rounds.at(-1) && (mockup.status.kind === "drawing" || mockup.status.kind === "starting"));

/** The mockup's busy work: a round drawing or the pick being wired in; the tab's spinner shows only then. */
export const busy = (mockup: Mockup | null) => Boolean(mockup && ["starting", "drawing", "building", "reviewing"].includes(mockup.status.kind));

/** The newest round has every variant in, nothing picked yet: the user's move, Use or a note. */
export const ready = (mockup: Mockup) => mockup.status.kind === "ready";

/** The user stopped its worker; notes can't reach it [D560]. */
export const stopped = (mockup: Mockup | null) => mockup?.status.kind === "stopped";

/** The header's status word, from Rust's status: Drawing B and C…, C wasn't drawn, Ready, Stopped, Building B into the app…, B built into the app, B picked · no real screen shown. */
export function statusOf(mockup: Mockup): string | null {
  const last = mockup.rounds.at(-1);
  const status = mockup.status;
  const picked = mockup.pick?.letter;
  // While a variant is missing, the record says which, not the worker's own line.
  const missing = last ? last.variants.filter((v) => !drawn(v) && !over(v)).map((v) => v.letter) : [];
  if (mockup.older) return "From an older build";
  switch (status.kind) {
    case "built":
      return status.real ? `${picked} built into the app` : `${picked} picked · no real screen shown`;
    case "stopped":
      return "Stopped";
    case "building":
      return mockup.doing ? `${mockup.doing.text.replace(/[.…]+$/, "")}…` : `Building ${status.pick} into the app…`;
    case "reviewing":
      return "Reviewing…";
    case "ready":
      return "Ready · pick one with Use, or leave a note";
    case "starting":
    case "drawing":
      return missing.length ? `Drawing ${listed(missing)}…` : null;
    case "waitingNotes":
      return missing.length ? `${listed(missing)} ${missing.length > 1 ? "weren’t" : "wasn’t"} drawn` : null;
    case "failed":
      return "Its worker couldn’t start";
    case "ended":
      return "Ended";
    default:
      return null;
  }
}

/** One moment of a mockup, as its chat row tells it [D2055, D560]. */
export type MockupMoment =
  | { kind: "drawing"; count: number }
  | { kind: "ready"; round: number | null; open: boolean }
  | { kind: "waiting" }
  | { kind: "notes"; count: number; on: string[]; round: number }
  | { kind: "picked"; letter: string; /** Its worker's turn ended with no real screen reported. */ ended?: boolean }
  | { kind: "built"; letter: string }
  | { kind: "stopped" }
  | { kind: "older" };

const notes = (n: number) => (n === 1 ? "1 note" : `${n} notes`);

/** "A", "A and B", "A, B and C". */
const listed = (names: string[]) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** The chat row's name: "Mockup" alone, the feature's title being its tab's [mockup-rebuild D16 flow 8, 9]. */
export const mockupName = (_title?: string) => "Mockup";

/** The chat row's moment, from where the mockup is now; `ready`: the row of that round's every variant in. */
export function momentOf(mockup: Mockup | null, count: number, ready?: number | null): MockupMoment {
  if (!mockup) return ready ? { kind: "ready", round: ready, open: false } : { kind: "drawing", count };
  if (mockup.older) return { kind: "older" };
  const [status, letter] = [mockup.status, mockup.pick?.letter ?? ""];
  if (status.kind === "built") return status.real ? { kind: "built", letter } : { kind: "picked", letter, ended: true };
  if (status.kind === "stopped" || status.kind === "failed" || status.kind === "ended") return { kind: "stopped" };
  if (status.kind === "building" || status.kind === "reviewing") return { kind: "picked", letter, ended: false };
  const open = mockup.rounds.length === (ready ?? mockup.rounds.length);
  if (ready) return { kind: "ready", round: ready, open };
  if (status.kind === "ready") return { kind: "ready", round: null, open: true };
  return status.kind === "waitingNotes" ? { kind: "waiting" } : { kind: "drawing", count: mockup.count };
}

/** A mockup row's two parts: its name, bright, and what's happening. */
export function mockupWords(moment: MockupMoment, name: string): [string, string] {
  switch (moment.kind) {
    case "drawing":
      return [name, moment.count === 1 ? "drawing 1 variant" : `drawing ${moment.count} variants`];
    case "ready":
      // Still the newest round, nothing picked: the user's move.
      if (!moment.open) return [name, `round ${moment.round ?? 1} ready`];
      return [name, `${moment.round ? `round ${moment.round} ready` : "ready"} · pick one with Use, or leave a note`];
    case "waiting":
      // Its worker's turn ended before the round was all in.
      return [name, "waiting for your notes"];
    case "notes":
      return [`You → ${name.toLowerCase()}`, `${notes(moment.count)} on ${listed(moment.on)} · round ${moment.round} drawing`];
    case "picked":
      return [name, moment.ended ? `${moment.letter} picked · no real screen shown` : `building ${moment.letter} into the app`];
    case "built":
      // Its review's words come with the review (M6): "B built · reviewed by ‹model›: 4 findings, 3 fixed".
      return [name, `${moment.letter} built`];
    case "stopped":
      return [name, "stopped"];
    case "older":
      return [name, "from an older build"];
  }
}
