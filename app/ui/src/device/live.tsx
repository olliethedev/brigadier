import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import { EmptyState } from "../components/empty-state";
import { ErrorLine } from "../components/error-line";
import { showToast } from "../components/toast";
import { ask, simHandlers, useDaemon } from "../daemon";
import { Phone } from "../icons";
import { run } from "../onboarding/api";
import { DEVICE_WORDS as W, type Device, type DeviceState, type LogLine, type SimInput, type SimPush } from "../../../shared/device";
import { DeviceTab } from "./tab";

/*
 * The Device tab, live (simulator.md "The tab"): the helper's frames over the daemon socket, H.264 through WebCodecs or
 * whole PNGs, drawn on a canvas; the owner's touches as 0–1 of the screen and keys while the canvas has focus. Rust
 * decides the take-over (sim/live.rs): the owner's first touch pauses the agent holding the device.
 */

type Listed = Device & { booted: boolean; holder: string | null };
type Picture = VideoFrame | ImageBitmap;
const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock", "Fn", "Dead", "Process", "Unidentified"]);
const LOG_CAP = 500;

/** `avc1.PPCCLL` from the key frame's SPS (NAL type 7): its profile, constraints and level bytes. */
function codecOf(data: Uint8Array): string | null {
  for (let at = 0; at + 6 < data.length; at++) {
    if (data[at] === 0 && data[at + 1] === 0 && data[at + 2] === 1 && (data[at + 3] & 0x1f) === 7) {
      return `avc1.${[data[at + 4], data[at + 5], data[at + 6]].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
    }
  }
  return null;
}

/** An image already turned by `rot` quarter turns (the emulator's SkinRotation): where a point on it is unturned. */
function unturn(u: number, v: number, rot: number): [number, number] {
  return rot === 1 ? [1 - v, u] : rot === 2 ? [1 - u, 1 - v] : rot === 3 ? [v, 1 - u] : [u, v];
}

/** Where the picture sits inside its `object-contain` canvas. */
function placed(canvas: HTMLCanvasElement) {
  const box = canvas.getBoundingClientRect();
  const scale = Math.min(box.width / canvas.width, box.height / canvas.height);
  const [width, height] = [canvas.width * scale, canvas.height * scale];
  return { left: box.left + (box.width - width) / 2, top: box.top + (box.height - height) / 2, width, height, box };
}

/** The session's device, live; `active` false (a hidden tab) stops the stream. */
export function DeviceView({ owner, active = true }: { owner: string; active?: boolean }) {
  const { daemon, rows } = useDaemon();
  const [devices, setDevices] = useState<Listed[] | { error: string }>();
  const [picked, setPicked] = useState<string>();
  const [state, setState] = useState<DeviceState>({ kind: "starting" });
  const [landscape, setLandscape] = useState(false);
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [apps, setApps] = useState<{ list: { id: string; name: string }[]; app?: string }>({ list: [] });
  const [bootAt, setBootAt] = useState<number>();
  const [now, setNow] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const watch = useRef<string | null>(null);
  const shown = useRef<{ picture?: Picture; rot: number; turn: number }>({ rot: 0, turn: 0 });

  const list = useCallback(() => ask({ op: "sim_devices" }, (reply) => setDevices(reply.ok ? reply.devices : { error: String(reply.error) })), []);
  useEffect(() => {
    if (daemon) list();
  }, [daemon, list]);

  const all = Array.isArray(devices) ? devices : [];
  const device =
    all.find((each) => each.id === picked) ??
    all.find((each) => each.holder === owner) ??
    all.find((each) => each.booted && !each.holder) ??
    all.find((each) => each.platform === "ios") ??
    all[0];
  const held = device?.holder && device.holder !== owner ? device.holder : null;
  const watching = Boolean(daemon && active && device?.booted && !held);
  // Only a watch hears its holder change: one held elsewhere is asked again till it's free.
  useEffect(() => {
    if (!held || !active || !daemon) return;
    const again = setInterval(list, 3000);
    return () => clearInterval(again);
  }, [held, active, daemon, list]);
  const title = (id: string) => rows?.find((row) => row.id === id)?.title || W.agent;

  const paint = useCallback(() => {
    const [view, picture] = [canvas.current, shown.current.picture];
    if (!view || !picture) return;
    const [width, height] = picture instanceof VideoFrame ? [picture.displayWidth, picture.displayHeight] : [picture.width, picture.height];
    // A quarter turn left for each of `turn`, about the middle.
    const turn = shown.current.turn;
    const [w, h] = turn % 2 ? [height, width] : [width, height];
    if (view.width !== w || view.height !== h) [view.width, view.height] = [w, h];
    const g = view.getContext("2d");
    if (!g) return;
    g.setTransform(1, 0, 0, 1, w / 2, h / 2);
    g.rotate((-turn * Math.PI) / 2);
    g.drawImage(picture, -width / 2, -height / 2);
    g.setTransform(1, 0, 0, 1, 0, 0);
  }, []);

  useEffect(() => {
    if (!watching || !device) return;
    setState({ kind: "starting" });
    setLogs([]);
    setApps({ list: [] });
    let app: string | null = null;
    let mine: string | null = null;
    let gone = false;
    let decoder: VideoDecoder | undefined;
    let configured = "";
    let askedKey = false;
    let skipping = false;
    let pngs = 0;
    const show = (picture: Picture) => {
      shown.current.picture?.close();
      shown.current.picture = picture;
      const wide = picture instanceof VideoFrame ? picture.displayWidth > picture.displayHeight : picture.width > picture.height;
      setLandscape(wide !== (shown.current.turn % 2 === 1));
      paint();
    };
    const keyframe = () => {
      if (askedKey || !mine) return;
      askedKey = true;
      ask({ op: "sim_input", watch: mine, keyframe: true });
    };
    const h264 = (push: Extract<SimPush, { ev: "frame" }>) => {
      const data = Uint8Array.fromBase64(push.data);
      const codec = push.key ? codecOf(data) : null;
      if (codec && `${codec} ${push.w}x${push.h}` !== configured) {
        if (decoder && decoder.state !== "closed") decoder.close();
        decoder = new VideoDecoder({
          output: show,
          // A lost place starts again from the next key frame.
          error: () => ((configured = ""), (askedKey = false), keyframe()),
        });
        decoder.configure({ codec, optimizeForLatency: true });
        configured = `${codec} ${push.w}x${push.h}`;
      }
      if (push.key) [askedKey, skipping] = [false, false];
      if (!decoder || decoder.state !== "configured") return keyframe();
      // A decoder falling behind skips to the next key frame rather than showing ever later frames (Orca caps at 8).
      if (!push.key && (skipping || decoder.decodeQueueSize > 3)) return ((skipping = true), keyframe());
      decoder.decode(new EncodedVideoChunk({ type: push.key ? "key" : "delta", timestamp: Math.round(performance.now() * 1000), data }));
    };
    const handler = (frame: Record<string, any>) => {
      if (frame.sim !== mine) return;
      const push = frame as SimPush;
      if (push.ev === "frame") {
        [shown.current.rot, shown.current.turn] = [push.rot ?? push.turn ?? 0, push.turn ?? 0];
        if (push.codec === "h264") return h264(push);
        // The newest PNG only: one still decoding when a newer lands is dropped.
        const n = ++pngs;
        void createImageBitmap(new Blob([Uint8Array.fromBase64(push.data)], { type: "image/png" })).then((bitmap) => (n === pngs && mine ? show(bitmap) : bitmap.close()));
      } else if (push.ev === "state") setState(push.state);
      else if (push.ev === "logs") setLogs((was) => [...was, ...push.lines].slice(-LOG_CAP));
      else if (push.ev === "apps") {
        // Another app's logs start afresh.
        if (push.app !== app) setLogs([]);
        app = push.app;
        setApps({ list: push.apps, app: push.app ?? undefined });
      }
      else if (push.ev === "tap") ring(push.x, push.y);
      else if (push.ev === "ended") setState({ kind: "helperFailed", reason: push.error });
    };
    simHandlers.add(handler);
    ask({ op: "sim_watch", device: device.id }, (reply) => {
      // An answer that lands after the view went stops its stream.
      if (gone) return reply.ok && ask({ op: "sim_watch", watch: reply.watch, stop: true });
      if (!reply.ok) return setState({ kind: "helperFailed", reason: String(reply.error) });
      mine = watch.current = reply.watch;
      // Frames that came before this answer were dropped, the first key frame among them.
      keyframe();
    });
    return () => {
      gone = true;
      simHandlers.delete(handler);
      if (mine) ask({ op: "sim_watch", watch: mine, stop: true });
      mine = watch.current = null;
      // No stream now (the daemon went, the tab hid): not shown as live; a new watch starts it again.
      setState({ kind: "starting" });
      if (decoder && decoder.state !== "closed") decoder.close();
      shown.current.picture?.close();
      shown.current = { rot: 0, turn: 0 };
    };
  }, [watching, device?.id, attempt, paint]);

  useEffect(() => {
    if (bootAt === undefined) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [bootAt]);

  const send = (input: SimInput) => watch.current && ask({ op: "sim_input", watch: watch.current, ...input });

  /** An agent's tap: the browser's press ring, at its point on the screen (overlay.ts pressAt). */
  function ring(x: number, y: number) {
    const view = canvas.current;
    if (!view?.parentElement || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // An agent's points are the screen as it reads, already turned.
    const [u, v] = [x, y];
    const at = placed(view);
    const mark = document.createElement("div");
    mark.className = "brigadier-agent-press";
    mark.dataset.x = String(at.left - at.box.left + u * at.width);
    mark.dataset.y = String(at.top - at.box.top + v * at.height);
    view.parentElement.append(mark);
    mark.animate([{ transform: "scale(0.4)", opacity: 0.9 }, { transform: "scale(1.3)", opacity: 0 }], { duration: 320, easing: "ease-out" }).finished.finally(() => mark.remove());
  }

  function press(phase: "down" | "move" | "up", event: PointerEvent<HTMLCanvasElement>) {
    const at = placed(event.currentTarget);
    const clamp = (n: number) => Math.min(1, Math.max(0, n));
    const [x, y] = unturn(clamp((event.clientX - at.left) / at.width), clamp((event.clientY - at.top) / at.height), shown.current.rot);
    send({ press: { phase, x, y } });
  }

  function key(event: KeyboardEvent<HTMLCanvasElement>) {
    // ⌘ combinations stay the app's (close, switch tabs); composing waits for its text.
    if (event.nativeEvent.isComposing || event.metaKey || MODIFIERS.has(event.key)) return;
    event.preventDefault();
    const mods = (["shift", "ctrl", "alt"] as const).filter((mod) => event[`${mod}Key`]);
    send({ key: { key: event.key, mods } });
  }

  const boot = () => {
    if (!device) return;
    setBootAt(Date.now());
    setNow(Date.now());
    ask({ op: "sim_boot", device: device.id }, (reply) => {
      setBootAt(undefined);
      if (!reply.ok) setState({ kind: "helperFailed", reason: String(reply.error) });
      list();
    });
  };

  if (!devices) return <EmptyState variant="centered" icon={Phone} title={W.finding} className="m-auto" />;
  if (!Array.isArray(devices)) return <ErrorLine error={devices.error} wrap className="m-auto px-5" />;
  if (!device) return <EmptyState variant="centered" icon={Phone} title={W.none} detail={W.noneLine} className="m-auto" />;

  const shownState: DeviceState = held
    ? { kind: "inUse", session: title(held) }
    : bootAt !== undefined
      ? { kind: "booting", seconds: Math.max(0, Math.floor((now - bootAt) / 1000)) }
      : state.kind === "helperFailed"
        ? state
        : !device.booted
          ? { kind: "off" }
          : state.kind === "live" && state.driver
            ? { kind: "live", driver: title(state.driver) }
            : state.kind === "paused"
              ? { kind: "paused", driver: title(state.driver) }
              : state;
  const driver = state.kind === "live" || state.kind === "paused" ? state.driver : undefined;
  const action =
    shownState.kind === "off"
      ? boot
      : shownState.kind === "inUse"
        ? () => void (window.location.hash = `#thread/${encodeURIComponent(held ?? "")}`)
        : () => (list(), setState({ kind: "starting" }), setAttempt((n) => n + 1));

  return (
    <DeviceTab
      devices={all}
      device={device}
      apps={apps.list}
      app={apps.app}
      state={shownState}
      landscape={landscape}
      logs={logs}
      screen={
        <div className="relative h-full w-full">
          <canvas
            ref={(view) => {
              canvas.current = view;
              paint();
            }}
            tabIndex={0}
            data-own-keys
            aria-label={device.name}
            className="h-full w-full touch-none object-contain outline-none"
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              event.currentTarget.focus();
              press("down", event);
            }}
            onPointerMove={(event) => event.currentTarget.hasPointerCapture(event.pointerId) && press("move", event)}
            onPointerUp={(event) => event.currentTarget.hasPointerCapture(event.pointerId) && press("up", event)}
            onPointerCancel={(event) => press("up", event)}
            onKeyDown={key}
          />
        </div>
      }
      on={{
        // Another device starts afresh, from a fresh list: the last one's failure isn't its.
        device: (id) => id !== device.id && (setPicked(id), setState({ kind: "starting" }), list()),
        app: (id) =>
          watch.current &&
          ask({ op: "sim_launch", watch: watch.current, app: id }, (reply) => reply.ok || showToast(String(reply.error), { tone: "error" })),
        button: (name) => send({ button: name }),
        continue: () => send({ paused: false }),
        stop: () => driver && run(["stop", driver]).catch((cause: unknown) => showToast(String(cause instanceof Error ? cause.message : cause), { tone: "error" })),
        action,
      }}
    />
  );
}
