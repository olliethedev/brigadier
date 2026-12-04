import { useEffect, useSyncExternalStore } from "react";

import { showToast } from "../components/toast";
import { ask, simHandlers, useDaemon } from "../daemon";
import { setPanelOpen, setPanelView } from "../panel/memory";

/*
 * Where device views live, app-wide (simulator.md "Several device views at once", D55): the Devices panel's tabs and
 * the one in front (D64), expanded or not, each picture in picture's corner and width, each window's bounds. Rust keeps
 * it (crates/cli/src/sim/views.rs) and tells every window each change; a change shows here at once.
 * A device is in one place: a panel tab, a PiP or a window; one in a window keeps its tab, resting (D57).
 */

export type Corner = "tl" | "tr" | "bl" | "br";
export type Pip = { device: string; corner: Corner; width: number };
export type Bounds = { x: number; y: number; w: number; h: number };
export type DeviceWindow = Bounds & { device: string };
export type Views = { tabs: string[]; active: string | null; expanded: boolean; pips: Pip[]; windows: DeviceWindow[] };

const PIP_WIDTH = 180;
let rev = -1;
let views: Views = { tabs: [], active: null, expanded: false, pips: [], windows: [] };
let loaded = false;
const listeners = new Set<() => void>();

function land(reply: Record<string, any>, opensPanel = false) {
  if (!reply.ok || reply.rev <= rev) return;
  rev = reply.rev;
  // Back to Brigadier from a device's window: the main window shows it in its panel (the window's own call can't).
  const back = opensPanel && reply.active && views.windows.some((each) => each.device === reply.active) && !(reply.windows ?? []).some((each: DeviceWindow) => each.device === reply.active);
  if (back) setPanelView("device");
  loaded = true;
  views = { tabs: reply.tabs ?? [], active: reply.active ?? null, expanded: Boolean(reply.expanded), pips: reply.pips ?? [], windows: reply.windows ?? [] };
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => (listeners.add(listener), () => void listeners.delete(listener));
let snapshot = { views, loaded };
const read = () => (snapshot.views === views && snapshot.loaded === loaded ? snapshot : (snapshot = { views, loaded }));

export function useViews(): { views: Views; loaded: boolean } {
  return useSyncExternalStore(subscribe, read);
}

/** Reads it on every connect and hears every window's change; the main window's panel `opensPanel` for a device sent back. */
export function useViewsFromRust(opensPanel = false): void {
  const { daemon } = useDaemon();
  useEffect(() => {
    const heard = (frame: Record<string, any>) => frame.sim === "views" && land(frame, opensPanel);
    simHandlers.add(heard);
    return () => void simHandlers.delete(heard);
  }, [opensPanel]);
  useEffect(() => {
    if (daemon) ask({ op: "sim_views" }, land);
  }, [daemon]);
}

function change(next: (now: Views) => Views) {
  views = next(views);
  for (const listener of listeners) listener();
  ask({ op: "sim_views", set: views }, (reply) => (reply.ok ? land(reply) : showToast(String(reply.error), { tone: "error" })));
}

const without = (now: Views, device: string, from: { tabs?: boolean; pips?: boolean; windows?: boolean }): Views => {
  const tabs = from.tabs ? now.tabs.filter((each) => each !== device) : now.tabs;
  const at = now.tabs.indexOf(device);
  const active = now.active === device && from.tabs ? (tabs[Math.max(0, at - 1)] ?? null) : now.active;
  return {
    ...now,
    tabs,
    active,
    pips: from.pips ? now.pips.filter((each) => each.device !== device) : now.pips,
    windows: from.windows ? now.windows.filter((each) => each.device !== device) : now.windows,
  };
};

/** Into the Devices panel, in front, which shows: Add, Expand back from a PiP, Back to Brigadier, Show here. */
export function toPanel(device: string) {
  change((now) => {
    const rest = without(now, device, { pips: true, windows: true });
    return { ...rest, tabs: rest.tabs.includes(device) ? rest.tabs : [...rest.tabs, device], active: device };
  });
  setPanelView("device");
}

export const showTab = (device: string) => change((now) => ({ ...now, active: device }));
export const closeTab = (device: string) => change((now) => without(now, device, { tabs: true }));
export const reorderTabs = (tabs: string[]) => change((now) => ({ ...now, tabs }));
export const setExpanded = (expanded: boolean) => change((now) => ({ ...now, expanded }));

/** Floating in the main window, out of the panel. */
export function toPip(device: string, corner: Corner = "tr") {
  // The panel's last device floating off leaves the chat the whole width (look 5).
  if (views.tabs.length === 1 && views.tabs[0] === device) setPanelOpen(false);
  change((now) => ({ ...without(now, device, { tabs: true, pips: true, windows: true }), pips: [...now.pips.filter((each) => each.device !== device), { device, corner, width: PIP_WIDTH }] }));
}
export const placePip = (device: string, corner: Corner, width: number) =>
  change((now) => ({ ...now, pips: now.pips.map((each) => (each.device === device ? { device, corner, width: Math.round(width) } : each)) }));
export const closePip = (device: string) => change((now) => without(now, device, { pips: true }));

/** In a window of its own at `bounds`; its panel tab, if any, rests with Show here (D57). */
export function toWindow(device: string, bounds: Bounds) {
  change((now) => ({ ...without(now, device, { pips: true, windows: true }), windows: [...now.windows.filter((each) => each.device !== device), { device, ...bounds }] }));
}
export const moveWindow = (device: string, bounds: Bounds) =>
  change((now) => ({ ...now, windows: now.windows.map((each) => (each.device === device ? { device, ...bounds } : each)) }));
export const closeWindow = (device: string) => change((now) => without(now, device, { windows: true }));

// The session holding each device, as its watch or the device list last told; `tab:<owner>` is a session's own
// main-area Device tab (D75).
const holders = new Map<string, string>();
const heldListeners = new Set<() => void>();
export function setHolder(key: string, holder: string | null | undefined) {
  if ((holders.get(key) ?? null) === (holder ?? null)) return;
  if (holder) holders.set(key, holder);
  else holders.delete(key);
  for (const listener of heldListeners) listener();
}
/** Whether an agent holds or drives the device (or a session's main-area device, `tab:<owner>`). */
export function useHeld(key: string | undefined): boolean {
  return useSyncExternalStore(
    (listener) => (heldListeners.add(listener), () => void heldListeners.delete(listener)),
    () => (key ? holders.has(key) || holders.has(`live:${key}`) : false),
  );
}

/** A new window's bounds: `width`×`height`, centred on the screen point `at` (main clamps it to its display). */
export const around = (at: { x: number; y: number }, width = 380, height = 820): Bounds => ({ x: Math.round(at.x - width / 2), y: Math.round(at.y - 20), w: width, h: height });

/** The picker in a panel tab: another device takes this one's tab, in front. */
export const replaceTab = (from: string, to: string) =>
  change((now) => {
    const tabs = now.tabs.filter((each) => each !== to).map((each) => (each === from ? to : each));
    return { ...now, tabs: tabs.includes(to) ? tabs : [...tabs, to], active: to };
  });
