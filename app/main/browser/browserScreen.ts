// CDP's own screencast, with one frame handed to the phone until it draws and acknowledges it.
import type { WebContents } from "electron";

type Frame = { op: "frame"; seq: number; w: number; h: number; jpeg: string };
type Watch = { token: unknown; seq: number; delivered: number; sessions: number[]; frame?: Frame; queued?: Record<string, any>; next?: (frame: object) => void; timer?: ReturnType<typeof setTimeout>; end: () => Promise<void> };
const watches = new Map<number, Watch>();
export const watching = (id: number) => watches.has(id);

function next(watch: Watch): Promise<object> {
  if (watch.next) throw new Error("A frame is already on its way.");
  if (watch.frame) { watch.delivered = watch.frame.seq; return Promise.resolve(watch.frame); }
  return new Promise((resolve) => {
    watch.next = resolve;
    watch.timer = setTimeout(() => {
      watch.next = undefined;
      resolve({ idle: true, seq: watch.delivered });
    }, 20_000);
  });
}

export async function screenCall(guest: WebContents, op: Record<string, unknown>, held: () => boolean): Promise<object> {
  const old = watches.get(guest.id);
  if (op.op === "screen_stop") {
    if (old && old.token === op.token) await old.end();
    return { ok: true };
  }
  if (op.op === "screen_ack") {
    if (!old || old.token !== op.token || op.seq !== old.delivered) throw new Error("This live view ended.");
    if (old.frame?.seq === op.seq) {
      old.frame = undefined;
      const sessions = old.sessions.splice(0);
      if (old.queued) {
        const params = old.queued;
        old.queued = undefined;
        old.sessions.push(params.sessionId);
        old.frame = { op: "frame", seq: ++old.seq, w: params.metadata.deviceWidth, h: params.metadata.deviceHeight, jpeg: params.data };
      }
      for (const sessionId of sessions) await guest.debugger.sendCommand("Page.screencastFrameAck", { sessionId });
    }
    return next(old);
  }
  if (op.op !== "screen_watch" || typeof op.token !== "string") throw new Error("Unknown live view call");
  if (old) await old.end();
  if (!guest.debugger.isAttached()) guest.debugger.attach("1.3");
  const watch: Watch = { token: op.token, seq: 0, delivered: 0, sessions: [], end: async () => {} };
  const message = (_event: Electron.Event, method: string, params: Record<string, any>) => {
    if (method !== "Page.screencastFrame") return;
    // Chromium may produce a second frame before its first ack; keep its final state off the wire.
    if (watch.frame) { watch.queued = params; return; }
    watch.sessions.push(params.sessionId);
    const { deviceWidth: w, deviceHeight: h } = params.metadata;
    watch.frame = { op: "frame", seq: ++watch.seq, w, h, jpeg: params.data };
    clearTimeout(watch.timer);
    if (watch.next) watch.delivered = watch.frame.seq;
    watch.next?.(watch.frame);
    watch.next = undefined;
  };
  let ending: Promise<void> | undefined;
  watch.end = () => ending ??= (async () => {
    clearTimeout(watch.timer);
    watch.next?.({ ended: true });
    guest.debugger.removeListener("message", message);
    guest.debugger.removeListener("detach", watch.end);
    guest.removeListener("destroyed", watch.end);
    if (!guest.isDestroyed() && guest.debugger.isAttached()) {
      await guest.debugger.sendCommand("Page.stopScreencast").catch(() => {});
      if (!held() && !guest.isDestroyed() && guest.debugger.isAttached()) guest.debugger.detach();
    }
    if (watches.get(guest.id) === watch) watches.delete(guest.id);
  })();
  watches.set(guest.id, watch);
  guest.debugger.on("message", message);
  guest.debugger.once("detach", watch.end);
  guest.once("destroyed", watch.end);
  const frame = next(watch);
  try {
    await guest.debugger.sendCommand("Page.startScreencast", { format: "jpeg", quality: 60, maxWidth: 780 });
    return await frame;
  } catch (error) {
    await watch.end();
    throw error;
  }
}
