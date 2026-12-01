// A mockup's tab [mockup-rebuild D13, D16 flow 10–15]: its sub-tab bar, the strip's own TabBar, All · A · B · C; one line
// with the feature, what its worker does and the rounds; All as Brigadier's pictures, a variant's sub-tab as its live page
// at full size with Point · Try, Fit, More like this and Use this; the notes tray; Mockup · Compare · Real once built [D2069].
import { type PointerEvent as ReactPointerEvent, useEffect, useEffectEvent, useState } from "react";

import { ZOOM_LEAST, ZOOM_MOST } from "../browser/keys";
import { Button } from "../components/button";
import { cx } from "../components/cx";
import { EmptyState } from "../components/empty-state";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "../components/menu";
import { type Choice, Segmented } from "../components/segmented";
import { ConfirmDialog } from "../components/confirm-dialog";
import { Check, CheckCircle, ChevronDown, Grid, Spinner } from "../icons";
import { TabBar } from "../shell/tab-bar";
import { matches } from "../shortcuts";
import { type PageOf, VariantColumn, type Zoom } from "./frame";
import { busy, drawingNow, drawn, type Load, type Mockup, pictureOf, ready as allIn, slots, statusOf, stopped, type Variant } from "../../../shared/mockup";
import { MockupTabIcon } from "./row";
import { type MockupNote, noteCount, type Notes } from "./notes";
import { type Send, Tray } from "./tray";

/** The zoom menu's steps, and the canvas's bounds for pinch or ⌘-scroll: those a live page's zoom follows. */
const ZOOMS = [30, 50, 100, 150, 200] as const;
const MIN_ZOOM = ZOOM_LEAST * 100;
const MAX_ZOOM = ZOOM_MOST * 100;

type Mode = "point" | "try";
/** Where the canvas is: its pan in px and its scale; fit is none of either. */
type Camera = { x: number; y: number; s: number };
const FIT: Camera = { x: 0, y: 0, s: 1 };

/** The camera at scale `next`, the canvas point under `at` (in the stage) staying put. */
function zoomed(camera: Camera, next: number, at: { x: number; y: number }): Camera {
  const s = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next * 100)) / 100;
  return { x: at.x - ((at.x - camera.x) * s) / camera.s, y: at.y - ((at.y - camera.y) * s) / camera.s, s };
}
type Compare = "mockup" | "compare" | "real";

const MODES: readonly Choice<Mode>[] = [
  { value: "point", label: "Point", tip: "Click anything to comment on it" },
  { value: "try", label: "Try", tip: "Clicks reach the page" },
];
const COMPARES: readonly Choice<Compare>[] = [
  { value: "mockup", label: "Mockup" },
  { value: "compare", label: "Compare" },
  { value: "real", label: "Real" },
];

/** Send and Use take the round shown, 1-based: the notes are on it, and the pick is its variant. */
export type MockupActions = {
  /** The notes, sent; with `from`, as new directions from that variant. */
  send: (round: number, to?: { from?: string; only?: string; /** A variant the round lacks, asked for. */ draw?: string }) => void;
  /** `only`: the variant its typed note is for. */
  use: (letter: string, round: number, only?: string) => void;
  /** Loads a frame's page again: a variant's letter, or "Real"; with its round, Brigadier checks it again too. */
  retry: (key: string, round?: number) => void;
  /** A variant that failed Brigadier's check for good, asked of its worker again. */
  again: (letter: string, round: number) => void;
  /** A variant's ✕, confirmed: dismissed, or its drawing stopped; false once Rust refused it. */
  dismiss: (letter: string, round: number) => Promise<boolean>;
  /** Its sub-tab came to the front, ready: its dot goes. */
  saw: (letter: string, round: number) => void;
  /** End mockup, asked first. */
  end: () => void;
  askAgain: () => void;
  openReal: () => void;
  openReview: () => void;
};

export function MockupView({
  owner,
  mockup,
  notes,
  onNotes,
  send,
  active,
  page,
  actions,
  loads = {},
}: {
  /** The session whose tab this is: a sub-tab's dot is its own. */
  owner: string;
  mockup: Mockup | null;
  notes: Notes;
  onNotes: (notes: Notes) => void;
  send: Send;
  /** The tab is in front: only then do its keys work. */
  active: boolean;
  page: PageOf;
  actions: MockupActions;
  loads?: Record<string, Load>;
}) {
  const newest = (mockup?.rounds.length ?? 1) - 1;
  // The newest round drawn: a later round draws while the one before stays up and takes notes.
  const last = mockup?.rounds[newest];
  // The newest drawn round when the tab last looked; when the tab opens, the round its unsent notes are on.
  const [seen, setSeen] = useState(-1);
  // One shown stays: its worker woken again (a dismiss, a fix) doesn't send the tab back a round.
  const ready = Math.max(seen, newest > 0 && last && (drawingNow(mockup!, last) || !last.variants.some(drawn)) ? newest - 1 : newest);
  // The round shown: null follows the newest drawn. A round drawn shows by itself unless notes wait, then "Show" [D2070].
  const [pinned, setPinned] = useState<number | null>(null);
  const [held, setHeld] = useState(false);
  if (mockup && seen !== ready) {
    setSeen(ready);
    const from = seen >= 0 ? seen : (notes.round ?? ready + 1) - 1;
    if (pinned === null && noteCount(notes) > 0 && ready > from) {
      setPinned(from);
      setHeld(true);
    }
  }
  const shownRound = Math.min(pinned ?? ready, newest);
  const [view, setView] = useState("all");
  const [mode, setMode] = useState<Mode>("point");
  // The frames sit on a canvas: drag or scroll pans it, pinch or ⌘-scroll zooms it, as a design canvas does.
  const [camera, setCamera] = useState<Camera>(FIT);
  const zoom: Zoom = camera.x === 0 && camera.y === 0 && camera.s === 1 ? "fit" : Math.round(camera.s * 100);
  // Space held: a drag anywhere pans, over the pages and pins too.
  const [space, setSpace] = useState(false);
  const [grabbing, setGrabbing] = useState(false);
  const [compare, setCompare] = useState<Compare>("compare");
  const [confirm, setConfirm] = useState<string | null>(null);
  // A confirm is on the round it was opened on: another shown, it closes, so Build never takes the wrong round's.
  const [confirmOn, setConfirmOn] = useState(shownRound);
  if (confirmOn !== shownRound) {
    setConfirmOn(shownRound);
    setConfirm(null);
  }
  const [stage, setStage] = useState<HTMLDivElement | null>(null);

  const round = mockup?.rounds[shownRound];
  // A dismissed one goes at once, before Rust's record says so; kept by round and letter, so a later round's B stays.
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const [closing, setClosing] = useState<string | null>(null);
  const variants = mockup && round ? slots(mockup, round).filter((v) => !v.dismissed && !dismissed.has(`${shownRound}:${v.letter}`)) : [];
  // A sub-tab gone, or another round shown without it: All is in front.
  if (view !== "all" && mockup && !variants.some((v) => v.letter === view)) setView("all");
  // An older round only shows, its sent notes with it; one held for unsent notes still takes them.
  const older = shownRound < ready && !held;
  const working = Boolean(mockup && !mockup.real && !mockup.pick && !older);
  const takes = working && !confirm;
  // Picked: only the pick shows, the others' pages gone with their code.
  const shown = view === "all" ? variants : variants.filter((v) => v.letter === view);
  // A note typed with one variant in view is that variant's.
  const only = !mockup?.pick && view !== "all" && variants.length > 1 ? view : undefined;
  const pins = older ? (round?.sent ?? []) : notes.pins;
  // Notes keep the round they're on, so the tab reopens on it.
  const note = (next: Notes) => onNotes({ ...next, round: shownRound + 1 });
  const changePins = (change: (pins: MockupNote[]) => MockupNote[]) => note({ ...notes, pins: change(notes.pins) });

  const showNewest = () => {
    setPinned(null);
    setHeld(false);
  };
  const build = () => {
    if (!confirm) return;
    actions.use(confirm, shownRound + 1, only);
    setConfirm(null);
  };
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const typing = event.target instanceof HTMLElement && event.target.closest("input, textarea, [contenteditable]");
    // A control the keyboard is on keeps Space for itself: Use, the pills.
    const control = event.target instanceof HTMLElement && event.target.tabIndex >= 0 && event.target.matches(":focus-visible");
    if (matches(event, "mockup-send")) {
      event.preventDefault();
      if (confirm) build();
      else if (working && !stopped(mockup) && noteCount(notes) && send !== "sending") actions.send(shownRound + 1, { only });
    } else if (event.key === " " && !typing && !control) {
      event.preventDefault();
      setSpace(true);
    } else if (event.key === "Escape" && !typing) {
      if (confirm) setConfirm(null);
      else setMode("point");
    }
  });
  useEffect(() => {
    if (!active) return;
    const up = (event: KeyboardEvent) => event.key === " " && setSpace(false);
    const blur = () => setSpace(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, [active]);
  // A ready variant's sub-tab in front, in the tab in front, is seen in this session [flow 11].
  const seenHere = shown[0]?.seen?.includes(owner);
  const frontReady = view !== "all" && shown[0]?.state === "ready" && shownRound === newest;
  useEffect(() => {
    if (active && frontReady && !seenHere) actions.saw(view, shownRound + 1);
  }, [active, frontReady, seenHere, view, shownRound]);
  // Pinch or ⌘-scroll zooms the canvas about the pointer; a plain scroll pans it. Over a page in Try, the page scrolls.
  // On the window: the pins over a live page are drawn outside the stage (frame.tsx's OverPage).
  useEffect(() => {
    if (!stage || !active) return;
    const onWheel = (event: WheelEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target || !(stage.contains(target) || target.closest("[data-slot=mockup-over-page]"))) return;
      event.preventDefault();
      const rect = stage.getBoundingClientRect();
      const at = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      setCamera((now) =>
        event.ctrlKey || event.metaKey ? zoomed(now, now.s * Math.exp(-event.deltaY * 0.01), at) : { ...now, x: now.x - event.deltaX, y: now.y - event.deltaY },
      );
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => window.removeEventListener("wheel", onWheel);
  }, [stage, active]);
  // A drag on the canvas's empty space pans it; with Space held or the middle button, a drag anywhere does, but on a
  // page in Try: that page has the pointer and the wheel, which the app never sees.
  const startPan = (event: ReactPointerEvent) => {
    const onCanvas = event.target instanceof Element && !event.target.closest("button, a, input, textarea, [data-slot=mockup-frame], [data-slot=mockup-over-page]");
    if (!(space || event.button === 1 || (event.button === 0 && onCanvas))) return;
    // Captured first, so a pin isn't dropped where the drag starts.
    event.preventDefault();
    event.stopPropagation();
    let last = { x: event.clientX, y: event.clientY };
    let moved = false;
    setGrabbing(true);
    const move = (next: PointerEvent) => {
      moved = true;
      const by = { x: next.clientX - last.x, y: next.clientY - last.y };
      last = { x: next.clientX, y: next.clientY };
      setCamera((now) => ({ ...now, x: now.x + by.x, y: now.y + by.y }));
    };
    const end = () => {
      setGrabbing(false);
      // A pan that ends on a picture doesn't open it: the click its release makes goes nowhere.
      if (moved) {
        const eat = (click: MouseEvent) => click.stopPropagation();
        window.addEventListener("click", eat, { capture: true, once: true });
        window.setTimeout(() => window.removeEventListener("click", eat, { capture: true }));
      }
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };
  // The menu's steps zoom about the stage's middle; Zoom to fit puts the canvas back.
  const zoomTo = (next: Zoom) => {
    if (next === "fit" || !stage) return setCamera(FIT);
    setCamera((now) => zoomed(now, next / 100, { x: stage.clientWidth / 2, y: stage.clientHeight / 2 }));
  };

  if (!mockup) {
    return <EmptyState variant="centered" as="div" title="No mockup here." detail="Its worker was deleted, or hasn't started drawing." className="flex-1 bg-mockup-stage p-6" />;
  }
  if (mockup.older) return <EmptyState variant="centered" as="div" title="This mockup is from an older build." detail="Ask Brigadier for a new one." className="flex-1 bg-mockup-stage p-6" />;
  if (stopped(mockup) && !mockup.rounds.some((r) => r.variants.some(drawn))) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 bg-mockup-stage p-6 text-sm text-quiet-foreground">
        The mockup worker stopped before drawing anything.
        <Button variant="outline" size="sm" onClick={actions.askAgain}>
          Ask again
        </Button>
      </div>
    );
  }
  const status = statusOf(mockup);
  // Every variant in and none picked: Use stands out on each, and the status says so.
  const picking = allIn(mockup) && shownRound === newest;
  const picked = mockup.pick?.letter ?? null;
  const pickedRound = mockup.pick?.round ?? shownRound + 1;
  const pickedVariant = (mockup.pick?.round ? (mockup.rounds[pickedRound - 1]?.variants ?? []) : variants).find((v) => v.letter === picked);
  const drawnCount = variants.filter(drawn).length;
  const hint = picking ? "Pick one with Use this, or click anything to leave a note." : !drawingNow(mockup, round) ? "Click anything to comment on it." : drawnCount ? `You can comment on ${variants.filter(drawn).map((v) => v.letter).join(", ")} now. Comments wait until you send them.` : null;
  const front = view === "all" ? undefined : shown[0];
  const columns =
    mockup.real && pickedVariant && front?.letter === picked
      ? [
          ...(compare !== "real" ? [{ variant: pickedVariant, label: `${picked} · Mockup`, why: `Round ${pickedRound} fixture`, n: pickedRound }] : []),
          ...(compare !== "mockup" ? [{ variant: { letter: "Real", name: "Real", url: mockup.real, state: "ready" as const }, label: `${picked} · Real`, why: mockup.real.replace(/^https?:\/\//, ""), n: 0 }] : []),
        ]
      : front ? [{ variant: front, label: front.name ? `${front.letter} · ${front.name}` : front.letter, why: front.why, n: shownRound + 1 }] : [];
  // The newest round's, before a pick, take ✕; dismissing the last one asks to end the mockup instead [flow 26, 27].
  const closable = shownRound === newest && !older && !picked && !mockup.real;
  const asked = variants.find((v) => v.letter === closing);
  const lastOne = variants.length === 1;
  const useThis = front && working && mockup.status.kind !== "building" && drawn(front);
  return (
    <section data-slot="mockup" aria-label={`Mockup: ${mockup.title}`} className="flex min-h-0 flex-1 flex-col bg-mockup-stage">
      <TabBar
        sub={{
          label: "Variants",
          active: view,
          onSelect: setView,
          onClose: setClosing,
          tabs: [
            { id: "all", name: "All", icon: <Grid className="size-icon-sm shrink-0" />, closable: false },
            ...variants.map((v) => ({
              id: v.letter,
              name: v.name ? `${v.letter} · ${v.name}` : v.letter,
              icon: <MockupTabIcon busy={v.state === "drawing" || Boolean(v.pending)} failed={v.state === "failed"} unread={shownRound === newest && v.state === "ready" && !v.seen?.includes(owner)} />,
              dim: v.state === "waiting",
              closable,
            })),
          ],
        }}
      />
      {/* One line: the feature, what its worker does now, the rounds once there are two; a variant's own controls [flow 13, 15]. */}
      <div className="flex h-panel-header shrink-0 items-center gap-2 border-b border-divider bg-background px-3 text-sm">
        <b className="min-w-0 truncate">{mockup.title}</b>
        {status && (
          <span role="status" className={cx("flex min-w-0 shrink items-center gap-1.5 truncate text-xs", mockup.real ? "text-success" : picking ? "font-medium text-foreground" : "text-muted-foreground")}>
            {mockup.real ? <CheckCircle className="size-icon-sm shrink-0" /> : !busy(mockup) ? null : <Spinner className="size-icon-sm shrink-0 animate-spin motion-reduce:animate-none" />}
            {status}
          </span>
        )}
        {mockup.rounds.length > 1 && (
          <Segmented
            label="Rounds"
            value={String(shownRound)}
            options={mockup.rounds.map((_, i) => ({ value: String(i), label: `Round ${i + 1}` }))}
            onChange={(value) => (Number(value) === ready ? showNewest() : (setPinned(Number(value)), setHeld(false)))}
          />
        )}
        {held && shownRound < ready && !mockup.pick && (
          <Button variant="link-blue" size="inline" onClick={showNewest}>
            Round {ready + 1} ready · Show
          </Button>
        )}
        <span className="flex-1" />
        {front && mockup.real && front.letter === picked && <Segmented label="Compare" value={compare} options={COMPARES} onChange={setCompare} />}
        {front && !mockup.real && (
          <>
            <Segmented label="Point or try" value={mode} options={MODES} onChange={setMode} />
            <ZoomMenu zoom={zoom} onChange={zoomTo} />
            {useThis && picking && !confirm && !stopped(mockup) && send !== "sending" && (
              <Button variant="ghost" size="xs" onClick={() => actions.send(shownRound + 1, { from: front.letter, only })}>
                More like this
              </Button>
            )}
            {useThis && (
              <Button variant={(confirm ? confirm === front.letter : picking) ? "default" : "soft"} size="xs" onClick={() => setConfirm(front.letter)}>
                Use this
              </Button>
            )}
          </>
        )}
      </div>
      {view === "all" ? (
        <AllView variants={variants} onOpen={setView} />
      ) : (
        <div ref={setStage} data-slot="mockup-stage" className={cx("relative min-h-0 flex-1 overflow-hidden", grabbing ? "cursor-grabbing" : space && "cursor-grab")} onPointerDownCapture={startPan}>
          <div data-slot="mockup-canvas" className="mockup-canvas flex size-full gap-2.5 p-2.5" data-pan-x={camera.x} data-pan-y={camera.y} data-scale={camera.s}>
            {columns.map(({ variant, label, why, n }) => (
              <VariantColumn
                // A new page or round starts the frame afresh, its screenshot fallback off.
                key={`${shownRound}:${variant.letter}:${variant.url ?? variant.shot ?? ""}`}
                bare={!mockup.real}
                variant={variant}
                label={label}
                why={why}
                drawing={variant.state === "drawing"}
                load={loads[variant.letter]}
                zoom={zoom}
                page={(key, url, zoom) => page(key, url, zoom, n)}
                notes={mockup.real ? [] : pins}
                pointing={takes && mode === "point"}
                onNotes={takes && !older && send !== "sending" ? changePins : undefined}
                use={null}
                picked={!mockup.real && confirm === variant.letter}
                dim={false}
                onAsk={working && !drawingNow(mockup, round) && !stopped(mockup) && send !== "sending" && shownRound === newest ? () => actions.send(shownRound + 1, { draw: variant.letter }) : undefined}
                onAgain={working && !stopped(mockup) && shownRound === newest ? () => actions.again(variant.letter, shownRound + 1) : undefined}
                onRetry={() => actions.retry(variant.letter, shownRound + 1)}
              />
            ))}
          </div>
        </div>
      )}
      <Tray
        notes={notes}
        onNotes={note}
        send={send}
        round={ready + 2}
        hint={hint}
        confirm={confirm ? { letter: confirm, others: variants.filter((v) => v.letter !== confirm && drawn(v)).map((v) => v.letter) } : null}
        stopped={stopped(mockup) || mockup.status.kind === "ended"}
        older={older ? shownRound + 1 : null}
        built={mockup.real ? picked : null}
        wiring={mockup.real ? null : picked}
        answered={ready > 0 && shownRound === ready ? (mockup.rounds[ready - 1]?.sent.length ?? 0) : 0}
        only={only ?? null}
        onSend={() => actions.send(shownRound + 1, { only })}
        onBuild={build}
        onCancel={() => setConfirm(null)}
        onNewest={showNewest}
        onEarlier={() => { setPinned(ready - 1); setHeld(false); }}
        onReal={actions.openReal}
        onReview={actions.openReview}
      />
      <ConfirmDialog
        open={Boolean(asked)}
        onOpenChange={(open) => !open && setClosing(null)}
        title={!asked ? null : lastOne ? "End the mockup?" : drawn(asked) || asked.state === "failed" ? `Dismiss ${asked.letter}?` : `Stop drawing ${asked.letter}?`}
        description={!asked ? null : lastOne ? `${asked.letter} is its last variant. Its worker stops drawing and the tab closes.` : drawn(asked) || asked.state === "failed" ? "Its page and code are removed." : "Its worker stops drawing it, and what it made of it is removed."}
        confirm={lastOne ? "End mockup" : drawn(asked ?? { letter: "", name: "" }) || asked?.state === "failed" ? "Dismiss" : "Stop drawing"}
        destructive
        onConfirm={() => {
          if (!asked) return;
          setClosing(null);
          if (lastOne) return actions.end();
          const letter = asked.letter;
          const key = `${shownRound}:${letter}`;
          setDismissed((now) => new Set(now).add(key));
          if (view === letter) setView("all");
          void actions.dismiss(letter, shownRound + 1).then((ok) => ok || setDismissed((now) => new Set([...now].filter((each) => each !== key))));
        }}
      />
    </section>
  );
}

/** All: Brigadier's pictures side by side, each in a box of its own shape, with its name and what it tries; a click opens
 *  its sub-tab [mockup-rebuild D16 flow 14]. */
function AllView({ variants, onOpen }: { variants: Variant[]; onOpen: (letter: string) => void }) {
  return (
    <div data-slot="mockup-all" className="flex min-h-0 flex-1 items-start gap-2.5 overflow-auto p-2.5">
      {variants.map((v) => {
        const picture = pictureOf(v);
        const words = v.state === "failed" ? `${v.letter} failed Brigadier’s check` : v.pending ? `Checking ${v.letter}…` : v.state === "drawing" ? `Drawing ${v.letter}…` : "Waiting";
        return (
          <button key={v.letter} type="button" aria-label={`Open ${v.letter}`} className="flex min-w-0 flex-1 cursor-pointer flex-col gap-1.5 rounded-control text-start focus-visible:focus-ring" onClick={() => onOpen(v.letter)}>
            <span className="flex min-w-0 flex-col text-sm">
              <b className="truncate">{v.name ? `${v.letter} · ${v.name}` : v.letter}</b>
              <span className="truncate text-xs text-muted-foreground">{v.why ?? "\u00a0"}</span>
            </span>
            {picture && v.state !== "failed" ? (
              <img src={picture} alt={`${v.letter}, Brigadier’s picture`} draggable={false} className="block h-auto w-full rounded-control border border-border select-none" />
            ) : (
              <span className="relative block w-full rounded-control border border-border bg-background">
                {/* The shape of Brigadier's picture (1280 × 800), so a picture coming in takes the box's place unmoved. */}
                <svg aria-hidden viewBox="0 0 16 10" className="block h-auto w-full" />
                <span className={cx("absolute inset-0 flex items-center justify-center text-sm", v.state === "failed" ? "text-destructive" : "text-muted-foreground", (v.state === "drawing" || v.pending) && "shimmer")}>{words}</span>
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Fit ⌄: the old tab's zoom menu, its steps and Zoom to fit. */
function ZoomMenu({ zoom, onChange }: { zoom: Zoom; onChange: (zoom: Zoom) => void }) {
  const row = (label: string, chosen: boolean, value: Zoom) => (
    <DropdownMenuItem key={label} onClick={() => onChange(value)}>
      <span className="flex-1">{label}</span>
      <Check className={cx("size-icon-sm", !chosen && "invisible")} />
    </DropdownMenuItem>
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="xs" aria-label={zoom === "fit" ? "Zoom: fit" : `Zoom: ${zoom}%`} />}>
        <span className="tabular-nums">{zoom === "fit" ? "Fit" : `${zoom}%`}</span>
        <ChevronDown className="text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-mockup-menu">
        {ZOOMS.map((step) => row(`${step}%`, zoom === step, step))}
        <DropdownMenuSeparator />
        {row("Zoom to fit", zoom === "fit", "fit")}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
