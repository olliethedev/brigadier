// A mockup's tab on Rust's mockup (`mockup <wid>`, relay/mockup.rs): each variant's page live in its frame as batch 5's
// browser pages are [D2066], the chat row with Open, and the tab's busy icon [D2055, D560].
import { useEffect, useRef, useState } from "react";

import { showToast } from "../components/toast";
import { useThread } from "../daemon";
import { followLayout } from "../browser/follow";
import { showPage } from "../browser/hole";
import { type BrowserBounds, placePage } from "../browser/layer";
import { closeBrowserPage, openPage, useBrowserPage, zoomPage } from "../browser/pages";
import { daemonRun, failure } from "../session/composer";
import { openReview } from "../panel/open";
import { CHAT, openTab, selectTab, type Tab } from "../shell/tab-store";
import type { Zoom } from "./frame";
import { type MockupActions, MockupView } from "./mockup";
import { busy, type Load, type Mockup } from "../../../shared/mockup";
import { markSeen, useGone, useMockup } from "./store";

export { useMockup } from "./store";
import { NO_NOTES, type Notes } from "./notes";
import { type MockupMoment, MockupRow, MockupTabIcon } from "./row";
import type { Send } from "./tray";

/** Typing in the note for all variants saves once it pauses. */
const DRAFT_MS = 400;

/** The chat row's moment, from where the mockup is now; `ready`: the row of that round's every variant in. */
function momentOf(mockup: Mockup | null, count: number, ready?: number | null): MockupMoment {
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

/**
 * "Plan card mockup · drawing 3 variants · Open" in the lead's chat, "Plan card mockup · round 1 ready · pick one with
 * Use, or leave a note · Open" once its variants are in, or a send of the user's notes, "You → Plan card mockup · 3
 * notes on A and B · round 2 drawing"; Open brings its own tab to the front.
 */
export function LiveMockupRow({ worker, count, on, round, ready }: { worker: string; count: number; on?: string[] | null; round?: number | null; ready?: number | null }) {
  const owner = useThread()?.id ?? "";
  const mockup = useMockup(worker);
  // Read and none: its worker was deleted, so it draws nothing more.
  const gone = useGone(worker);
  const moment: MockupMoment = round ? { kind: "notes", count, on: on ?? [], round } : gone ? { kind: "stopped" } : momentOf(mockup, count, ready);
  return <MockupRow title={mockup?.title} moment={moment} live={!round && !ready && busy(mockup)} onOpen={gone ? undefined : () => openTab(owner, "mockup", worker)} />;
}

/** The news session `owner` last saw in the mockup's tab. */
const seenIn = (mockup: Mockup | null, owner: string) => mockup?.sessions.find((s) => s.id === owner)?.seen ?? 0;

/** A mockup tab's icon: the spinner while busy, else a blue dot while its news is unseen in this session, as its row's [D560]. */
export function LiveMockupTabIcon({ owner, worker }: { owner: string; worker: string }) {
  const mockup = useMockup(worker);
  return <MockupTabIcon busy={busy(mockup)} unread={(mockup?.news ?? 0) > seenIn(mockup, owner)} />;
}

/** Saves the notes still unsaved as the mockup's draft, once. */
function saveDraft(worker: string, unsaved: { current: Notes | null }) {
  const notes = unsaved.current;
  // Kept till saved: one that fails saves again with the next change or as the tab closes.
  if (notes)
    void daemonRun(["mockup", worker, "draft", JSON.stringify(notes)]).then((reply) => {
      if (reply.ok === true && unsaved.current === notes) unsaved.current = null;
    });
}

const boundsOf = (element: HTMLElement): BrowserBounds => {
  const rect = element.getBoundingClientRect();
  return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
};

/** The part of `a` inside `b`, or null when none is. */
function clip(a: BrowserBounds, b: BrowserBounds): BrowserBounds | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const width = Math.min(a.x + a.width, b.x + b.width) - x;
  const height = Math.min(a.y + a.height, b.y + b.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

/** One frame's live page, opened while its tab is in front and placed over its box as a Browser tab's is. */
function LivePage({ owner, tab, url, zoom, active, onLoad }: { owner: string; tab: string; url: string; zoom: Zoom; active: boolean; onLoad: (load: Load | null) => void }) {
  // Its own page each time it mounts: a frame coming in can't take the one going out's as already made.
  const [id] = useState(() => `${tab}-${crypto.randomUUID()}`);
  const box = useRef<HTMLDivElement>(null);
  const page = useBrowserPage(id);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!active || page || failed || !box.current) return;
    openPage(owner, id, url, boundsOf(box.current)).catch(() => setFailed(true));
  }, [owner, id, url, active, page, failed]);
  useEffect(() => () => closeBrowserPage(id), [id]);
  useEffect(() => onLoad(failed || page?.failed ? "failed" : !page?.ready || page.loading ? "loading" : null), [failed, page?.failed, page?.ready, page?.loading]);
  useEffect(() => {
    if (page?.ready) zoomPage(id, zoom === "fit" ? 1 : zoom / 100);
  }, [id, zoom, page?.ready]);
  useEffect(() => {
    const element = box.current;
    if (!page?.ready || !element || !active) return;
    let placed = "";
    const place = () => {
      const rect = boundsOf(element);
      const bounds = !element.closest("[inert]") && rect.width > 0 && rect.height > 0 ? rect : null;
      // The page is placed whole on the canvas, and shows only where the stage does.
      const stage = element.closest("[data-slot=mockup-stage]");
      const shown = bounds && stage ? clip(bounds, boundsOf(stage as HTMLElement)) : bounds;
      const key = JSON.stringify([bounds, shown]);
      if (key === placed) return;
      placed = key;
      placePage(id, bounds);
      showPage(id, shown);
    };
    const stop = followLayout(() => [element], place);
    return () => {
      stop();
      placePage(id, null);
      showPage(id, null);
    };
  }, [id, page?.ready, active]);
  return <div ref={box} className="size-full" />;
}

/** A mockup's tab of `owner`'s tabs, on its worker's mockup. */
export function MockupTab({ owner, tab, active }: { owner: string; tab: Tab; active: boolean }) {
  const worker = tab.target ?? "";
  const mockup = useMockup(worker);
  // The notes as Rust keeps them till changed here; each change goes back, so they survive closing the tab [D2055].
  const [changed, setChanged] = useState<Notes | null>(null);
  const notes = changed ?? mockup?.draft ?? NO_NOTES;
  const [send, setSend] = useState<Send>("idle");
  const unsaved = useRef<Notes | null>(null);
  // A send's id, the same on its retries till one goes through.
  const sendCid = useRef<string | null>(null);
  useEffect(() => {
    if (!changed) return;
    unsaved.current = changed;
    const timer = window.setTimeout(() => saveDraft(worker, unsaved), DRAFT_MS);
    return () => window.clearTimeout(timer);
  }, [worker, changed]);
  // A change still waiting to save when the tab closes saves then.
  useEffect(() => () => saveDraft(worker, unsaved), [worker]);
  // The tab in front sees its news: the icon's dot and the session row's go till the next, here at once.
  const unseen = Boolean(mockup && mockup.news > seenIn(mockup, owner));
  useEffect(() => {
    if (!active || !unseen || !mockup) return;
    markSeen(owner, worker, mockup.news);
    void daemonRun(["mockup", worker, "seen", owner, String(mockup.news)]);
  }, [active, unseen, owner, worker, mockup]);
  const [loads, setLoads] = useState<Record<string, Load>>({});
  // A frame's page by letter and address, so a new address loads anew; Retry bumps its try. A round shown remounts its frames.
  const [tries, setTries] = useState<Record<string, number>>({});
  const loaded = (key: string) => (load: Load | null) =>
    setLoads((now) => {
      const { [key]: _, ...rest } = now;
      return load ? { ...rest, [key]: load } : rest;
    });
  // A variant's frame loaded or failed, into its record's `live`, apart from its check [flow 18].
  const frameState = (key: string, url: string, load: Load | null) => {
    if (load === "loading" || !mockup) return;
    const n = mockup.rounds.findLastIndex((r) => r.variants.some((v) => v.letter === key && v.url === url)) + 1;
    if (n) void daemonRun(["mockup", worker, "frame", String(n), key, load ?? "loaded", load ? "It didn’t load in its frame." : ""]);
  };
  const actions: MockupActions = {
    // One message to the worker, steered into its turn [D300]; a failure keeps the notes for Retry.
    send: (shown, to) => {
      setSend("sending");
      // Ask for a missing variant goes alone: the unsent notes stay the user's.
      const sent = to?.draw ? NO_NOTES : notes;
      // The notes go with the send, not as a draft a closing tab would write back; a failed one keeps them.
      if (!to?.draw) unsaved.current = null;
      sendCid.current ??= crypto.randomUUID();
      void daemonRun(["mockup", worker, "send", JSON.stringify({ ...sent, round: shown, cid: sendCid.current, ...to })]).then((reply) => {
        if (reply.ok !== true) {
          if (!to?.draw) unsaved.current ??= sent;
          // A refused send never went: its retry is a new one.
          if (reply.error === "refused") sendCid.current = null;
          setSend("failed");
          showToast(failure(reply), { tone: "error" });
          return;
        }
        sendCid.current = null;
        if (!to?.draw) setChanged(NO_NOTES);
        setSend("idle");
      });
    },
    // The pick goes to the worker to wire in, the unsent notes with it [D2068]; to the lead if the worker was stopped.
    use: (letter, shown, only) => {
      const sent = notes;
      unsaved.current = null;
      void daemonRun(["mockup", worker, "use", letter, JSON.stringify({ ...sent, round: shown, only })]).then((reply) => {
        if (reply.ok !== true) {
          unsaved.current ??= sent;
          return showToast(failure(reply), { tone: "error" });
        }
        setChanged(NO_NOTES);
        if (reply.message) showToast(String(reply.message));
      });
    },
    retry: (key, round) => {
      loaded(key)(null);
      setTries((now) => ({ ...now, [key]: (now[key] ?? 0) + 1 }));
      if (round) void daemonRun(["mockup", worker, "recheck", String(round), key]);
    },
    again: (letter, round) =>
      void daemonRun(["mockup", worker, "again", String(round), letter]).then((reply) => {
        if (reply.ok !== true) showToast(failure(reply), { tone: "error" });
      }),
    askAgain: () => selectTab(owner, CHAT),
    openReal: () => mockup?.real && openTab(owner, "browser", mockup.real),
    openReview: () => openReview(owner),
  };
  return (
    <MockupView
      mockup={mockup}
      notes={notes}
      onNotes={setChanged}
      send={send}
      active={active}
      loads={loads}
      actions={actions}
      page={(key, url, zoom) => (
        <LivePage key={`${key}-${url}-${tries[key] ?? 0}`} owner={owner} tab={tab.id} url={url} zoom={zoom} active={active} onLoad={(load) => (loaded(key)(load), frameState(key, url, load))} />
      )}
    />
  );
}
