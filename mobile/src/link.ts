// The stream to the Mac as JS sees it: the shared client (D58) over the native module's decrypted bytes.
import Link, { type Via } from "../modules/link";
import type { Usage } from "../../app/shared/away";
import { client, type Frame } from "../../app/shared/client";
import { store } from "../../app/shared/store";


const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
function toBase64(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

let live = false;
// The open stream's number; the native module's events for any other are stale.
let stream = -1;
// Moves on at each connect and close, so an older connect's late result changes nothing.
let attempt = 0;
// How many times `close` was called: a flow that saw it change was cancelled.
let closes = 0;
export const closeCount = () => closes;
/** The open stream's number, -1 when none: a flow that saw it change is on another stream, or none. */
export const streamNow = () => stream;
// The key of the Mac the last connect went to: what keeps one Mac's drafts and sends from another's.
let mac = "";
export const macNow = () => mac;
let frames: Frame[] = [];
let waiting: ((f: Frame | null) => void) | null = null;
const closed = new Set<(paused?: number) => void>();
const moved = new Set<() => void>();

/** How the open stream reaches its Mac (null with none), and its relay use this month while its relay is on [D11]. */
export const way = store<{ via: Via | null; usage: Usage | null }>({ via: null, usage: null });

// A candidate stream on a better way while it signs in beside the open one (`upgrade`), -1 with none, and who waits
// for its next frame.
let probe = -1;
let probeWaiting: ((f: Frame | null) => void) | null = null;
const probeWire = client(
  (frame) => Link.probeWrite(toBase64(frame)),
  (frame) => {
    const w = probeWaiting;
    probeWaiting = null;
    w?.(frame);
  },
);

// Screens whose state lives on the open stream (a terminal's grant and watch): no upgrade while any is open.
let holds = 0;
/** Keeps the open stream from moving to a better way until the returned release is called [D11]. */
export function holdStream() {
  holds++;
  let held = true;
  return () => {
    if (held) holds--;
    held = false;
  };
}

function endProbe() {
  probe = -1;
  probeWaiting?.(null);
  probeWaiting = null;
}

// Once signed in, the Mac's pushes go here instead of to `next`.
let pushes: ((f: Frame) => void) | null = null;

const wire = client(
  (frame) => Link.write(toBase64(frame)),
  (frame) => {
    const w = waiting;
    waiting = null;
    w ? w(frame) : pushes ? pushes(frame) : frames.push(frame);
  },
);

/** Where the Mac's pushes go from now on, those that came while signing in first; null hands them to `next` again. */
export function onPush(f: ((f: Frame) => void) | null) {
  pushes = f;
  if (f) frames.splice(0).forEach(f);
}

/** The open stream's requests and frames are done with: each waiting one is told "closed". */
function forget() {
  wire.reset();
  for (const reply of wire.drop()) reply({ ok: false, error: "closed" });
  frames = [];
  waiting?.(null);
  waiting = null;
}

function lost() {
  live = false;
  stream = -1;
  forget();
  endProbe();
  way.set({ ...way.get(), via: null });
}

Link.addListener("data", ({ b, n }) => (n === stream ? wire.receive(fromBase64(b)) : n === probe && probeWire.receive(fromBase64(b))));
Link.addListener("closed", ({ n, paused }) => {
  if (n === probe) return endProbe();
  if (n !== stream) return;
  lost();
  for (const f of closed) f(paused);
});

export async function connect(...args: Parameters<typeof Link.connect>) {
  const mine = ++attempt;
  const was = live;
  lost();
  // The stream this replaces ends here, as in `close`: its signed-in pushes stop catching the new stream's frames.
  if (was) for (const f of closed) f();
  mac = args[1];
  const r = await Link.connect(...args);
  if (mine !== attempt) return { error: "closed" as const };
  live = r.stream !== undefined;
  stream = r.stream ?? -1;
  way.set({ ...way.get(), via: r.via ?? null });
  return r;
}

/**
 * Moves the open stream to a better way to its Mac, `targets` (Wi-Fi's before Tailscale's), without dropping it: a
 * candidate stream signs in with `resume` beside it and takes its place only once the Mac says it is signed in; any
 * failure leaves the open stream as it was. On a move, requests waiting on the old stream get "closed" and its pushes
 * stop, without the closed listeners: the caller says `hello` and subscribes again. Returns the new way, else null [D11].
 */
export async function upgrade(targets: string[]): Promise<Via | null> {
  if (!live || probe >= 0 || holds > 0 || targets.length === 0) return null;
  const was = stream;
  // 0 while it opens: one upgrade at a time.
  probe = 0;
  const r: Awaited<ReturnType<typeof Link.probe>> = await Link.probe(mac, targets).catch(() => ({ error: "unreachable" }));
  if (probe === 0) probe = -1;
  if (r.stream === undefined) return null;
  const n = r.stream;
  // A connect or close since then has ended the candidate natively.
  if (stream !== was || !live) return null;
  probe = n;
  probeWire.reset();
  const answer = new Promise<Frame | null>((done) => (probeWaiting = done));
  const timer = setTimeout(endProbe, 10_000);
  probeWire.send({ resume: true });
  const said = await answer;
  clearTimeout(timer);
  if (said?.signed !== true || stream !== was || probe !== n || holds > 0) {
    if (probe === n) endProbe();
    Link.dropProbe();
    return null;
  }
  probe = -1;
  if (!Link.promote()) return null;
  stream = n;
  forget();
  for (const f of moved) f();
  way.set({ ...way.get(), via: r.via ?? null });
  return r.via ?? null;
}

/** Ends the open stream; given `n`, only if that is still the open one (a superseded attempt never ends a newer). */
export function close(n?: number) {
  if (n !== undefined && (n < 0 || n !== stream)) return;
  attempt++;
  closes++;
  const was = live;
  Link.close();
  lost();
  // Its native `closed` event is dropped now (the stream's number is gone), so the open stream's end is told here.
  if (was) for (const f of closed) f();
}

/** A frame with no reply id (pairing's `sig`; the Mac ignores the id the client adds). */
export const send = (frame: object) => wire.send(frame);

/**
 * Sends a request; `onReply` gets its reply, or `{ok: false, error: "closed"}` if the stream ends first or no reply
 * comes in `ms` (then the stream is taken as dead and closed). Returns its id, which the Mac's pushes for it carry (a
 * thread's `watch`). Throws when not connected.
 */
export function request(req: object, onReply: (f: Frame) => void, ms = 30_000): number {
  const timer = setTimeout(close, ms);
  try {
    return wire.ask(req, (reply) => {
      clearTimeout(timer);
      onReply(reply);
    });
  } catch (e) {
    clearTimeout(timer);
    throw e;
  }
}

/** A request and its reply, as `request`. */
export function ask(req: object): Promise<Frame> {
  return new Promise((done) => void request(req, done));
}

/** The next frame that isn't a reply, or null once the stream is closed; after `ms` the stream is closed. */
export function next(ms = 30_000): Promise<Frame | null> {
  if (frames.length) return Promise.resolve(frames.shift()!);
  if (!live) return Promise.resolve(null);
  return new Promise((done) => {
    const timer = setTimeout(close, ms);
    waiting = (f) => {
      clearTimeout(timer);
      done(f);
    };
  });
}

/** Called when the open stream moves to a better way (`upgrade`): what lived on the old one is gone; returns the unsubscribe. */
export function onMoved(f: () => void) {
  moved.add(f);
  return () => void moved.delete(f);
}

/** Called when the open stream ends, with until when the relay paused it (unix s; 0: no date) if it did; returns the unsubscribe. */
export function onClosed(f: (paused?: number) => void) {
  closed.add(f);
  return () => void closed.delete(f);
}
