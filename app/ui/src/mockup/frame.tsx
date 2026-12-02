// The variant open in Single, its live frame [D2066], with the old tab's image states: waiting, drawing, loading, and a
// page that won't load with Retry and its screenshot [D2055].
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { ZOOM_LEAST, ZOOM_MOST } from "../browser/keys";
import { Button } from "../components/button";
import { cx } from "../components/cx";
import { followLayout } from "../browser/follow";
import { ImageSquare } from "../icons";
import { drawn, type Load, MOCKUP_VIEWPORT, over, pictureOf, type Variant } from "../../../shared/mockup";
import type { MockupNote } from "./notes";
import { PinLayer } from "./pins";

/** "fit", or a zoom in percent. */
export type Zoom = "fit" | number;

/** The canvas's bounds for pinch or ⌘-scroll: those a live page's zoom follows. */
const MIN_ZOOM = ZOOM_LEAST * 100;
const MAX_ZOOM = ZOOM_MOST * 100;

/** Where the canvas is: its pan in px and its scale; fit is none of either. */
export type Camera = { x: number; y: number; s: number };
export const FIT: Camera = { x: 0, y: 0, s: 1 };

/** The camera at scale `next`, the canvas point under `at` (in the stage) staying put. */
export function zoomed(camera: Camera, next: number, at: { x: number; y: number }): Camera {
  const s = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next * 100)) / 100;
  return { x: at.x - ((at.x - camera.x) * s) / camera.s, y: at.y - ((at.y - camera.y) * s) / camera.s, s };
}

/** Centers every Gallery row in its stage; Single fits its page inside the frame. */
export function fitCanvas(stage: HTMLElement): Camera {
  const content = stage.querySelector<HTMLElement>("[data-slot=mockup-gallery]");
  if (!content || !content.offsetWidth || !content.offsetHeight) return FIT;
  const s = Math.min(1, stage.clientWidth / content.offsetWidth, stage.clientHeight / content.offsetHeight);
  return { x: (stage.clientWidth - content.offsetWidth * s) / 2 - content.offsetLeft * s, y: (stage.clientHeight - content.offsetHeight * s) / 2 - content.offsetTop * s, s };
}

/** Draws a variant's live page at `url`, or the real screen's (`key` "real"). */
/** `round`: the round the column shows, 1-based; 0 for none of the record's (the real screen). */
export type PageOf = (key: string, url: string, zoom: Zoom, round?: number, visible?: boolean, fit?: number) => ReactNode;

/** The center of an empty or busy frame. */
const MIDDLE = "flex size-full flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground";

export function VariantColumn({
  variant,
  label,
  drawing,
  stopped = false,
  fixing = false,
  load,
  zoom,
  page,
  notes,
  pointing,
  cover,
  visible = true,
  onNotes,
  onAsk,
  onAgain,
  onRetry,
}: {
  variant: Variant;
  /** "A · Roomy". */
  label: string;
  /** The variant the round draws now, of those not drawn yet. */
  drawing: boolean;
  /** Its worker was stopped: what isn't drawn reads stopped, as All's [flow 38]. */
  stopped?: boolean;
  /** Its worker is at work on the round, so a failed check is being fixed. */
  fixing?: boolean;
  load?: Load;
  zoom: Zoom;
  page: PageOf;
  notes: readonly MockupNote[];
  pointing: boolean;
  /** Neither Annotate nor Try: the page shows, inert, and a drag on it pans [mockup-rebuild D78]. */
  cover: boolean;
  visible?: boolean;
  onNotes?: (change: (pins: MockupNote[]) => MockupNote[]) => void;
  /** Its worker's turn ended without it: Ask for it. */
  onAsk?: () => void;
  /** It failed Brigadier's check and nothing fixes it now: Ask again. */
  onAgain?: () => void;
  onRetry: () => void;
}) {
  const [shot, setShot] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);
  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    const place = () => {
      if (element.clientWidth && element.clientHeight) setFit(Math.min(element.clientWidth / MOCKUP_VIEWPORT.width, element.clientHeight / MOCKUP_VIEWPORT.height));
    };
    const observer = new ResizeObserver(place);
    observer.observe(element);
    place();
    return () => observer.disconnect();
  }, []);
  // Loads are kept by letter: a new page or round (this column's key) tries its page afresh, not failed from the last.
  useEffect(() => {
    if (load === "failed") onRetry();
  }, []);
  const letter = variant.letter;
  const shotUrl = pictureOf(variant);
  // A checked page that stopped loading since, in its frame or Retry's check [flow 18].
  const wontLoad = drawn(variant) && (load === "failed" || variant.live?.state === "failed");
  const live = Boolean(variant.url && !shot && !wontLoad && load !== "loading");
  let content: ReactNode;
  if (variant.state === "failed") {
    const error = variant.checked?.errors[0];
    content = (
      <div role="alert" className={MIDDLE}>
        <span className="text-destructive">{letter} failed Brigadier’s check</span>
        {error && <code className="line-clamp-3 max-w-prose font-mono text-xs break-words">{error}</code>}
        {fixing && !over(variant) ? (
          <span className="shimmer">Its worker is fixing it…</span>
        ) : (
          onAgain && (
            <Button variant="outline" size="sm" onClick={onAgain}>
              Ask again
            </Button>
          )
        )}
      </div>
    );
  } else if (!drawn(variant) && !(variant.dismissed && shotUrl)) {
    // A dismissed one keeps its picture to look at, below [M7e].
    content = variant.pending ? (
      <div className={MIDDLE}><span className="shimmer">Checking {letter}…</span></div>
    ) : drawing ? (
      <div className={MIDDLE}><span className="shimmer">Drawing {letter}…</span></div>
    ) : onAsk ? (
      <div className={MIDDLE}>
        {letter} wasn’t drawn
        <Button variant="outline" size="sm" onClick={onAsk}>
          Ask for {letter}
        </Button>
      </div>
    ) : (
      <div className={MIDDLE}>{stopped ? "Stopped" : "Waiting"}</div>
    );
  } else if (variant.url && !shot && wontLoad) {
    // Its last picture stays under the line, so the user still sees what it was.
    content = (
      <div role="alert" className="relative size-full">
        {shotUrl && <img src={shotUrl} alt={`${label}, its last picture`} draggable={false} className="size-full object-contain object-top opacity-40 select-none" />}
        <div className={cx(MIDDLE, "absolute inset-0")}>
          <ImageSquare className="size-icon-lg" />
          {letter}’s page won’t load now
          {variant.live?.error && <span className="line-clamp-2 max-w-prose text-xs break-words">{variant.live.error}</span>}
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onRetry}>
              Retry
            </Button>
            {shotUrl && (
              <Button variant="ghost" size="sm" onClick={() => setShot(true)}>
                Show its picture
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  } else if (variant.url && !shot) {
    // Its gallery picture stays underneath until the live page has painted [mockup-rebuild D100].
    content = (
      <>
        {shotUrl && <img src={shotUrl} alt={`${label}, its picture`} draggable={false} className="absolute inset-0 size-full object-contain object-top select-none" />}
        {page(letter, variant.url, zoom, undefined, undefined, fit)}
        {!shotUrl && load === "loading" && <div role="status" className={cx(MIDDLE, "absolute inset-0 bg-background")}><span className="shimmer">Loading {letter}…</span></div>}
      </>
    );
  } else {
    content = (
      <img src={shotUrl ?? ""} alt={`${label}, its picture`} draggable={false} className="size-full object-contain object-top select-none" />
    );
  }
  const pins = visible && drawn(variant) && <PinLayer variant={letter} url={live ? (variant.url ?? undefined) : undefined} picture={live ? undefined : (shotUrl ?? undefined)} notes={notes} pointing={pointing} cover={cover} onNotes={onNotes} />;
  return (
    <div data-slot="mockup-variant" className="flex min-w-0 flex-1 flex-col">
      <div ref={frame} data-slot="mockup-frame" className={cx("relative min-h-0 flex-1 overflow-hidden rounded-control border", variant.state === "failed" ? "border-destructive-border bg-destructive-wash" : "border-border bg-background")}>
        {content}
        {pins && (live ? <OverPage inStage={variant.url?.startsWith("mockup:")}>{pins}</OverPage> : pins)}
      </div>
    </div>
  );
}

/**
 * Draws `children` over a live page in the frame, unscaled by the canvas, on the frame's box while the frame shows. A
 * webview lies beneath the app, which shows it through a hole (browser/hole.ts), so they go at the end of the body; a
 * one-file page's frame is in the app's own page (`inStage`), so they go after the canvas in its stage, above it.
 */
function OverPage({ children, inStage = false }: { children: ReactNode; inStage?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<{ frame: DOMRect; stage: DOMRect } | null>(null);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    let placed = "";
    const stop = followLayout(
      () => [element],
      () => {
        const r = element.getBoundingClientRect();
        const stage = element.closest("[data-slot=mockup-stage]")?.getBoundingClientRect() ?? r;
        const next = !element.closest("[inert]") && element.checkVisibility({ visibilityProperty: true }) && r.width > 0 && r.height > 0 ? { frame: r, stage } : null;
        const key = JSON.stringify(next);
        if (key !== placed) {
          placed = key;
          setRect(next);
        }
      },
    );
    return stop;
  }, []);
  const host = (inStage && box.current?.closest("[data-slot=mockup-stage]")) || document.body;
  return (
    <>
      <div ref={box} className="pointer-events-none absolute inset-0" />
      {rect &&
        createPortal(
          <div className="mockup-over pointer-events-none fixed z-1 overflow-hidden" data-left={rect.stage.left} data-top={rect.stage.top} data-width={rect.stage.width} data-height={rect.stage.height}>
            <div
              data-slot="mockup-over-page"
              className="mockup-over absolute overflow-hidden rounded-control"
              data-left={rect.frame.left - rect.stage.left}
              data-top={rect.frame.top - rect.stage.top}
              data-width={rect.frame.width}
              data-height={rect.frame.height}
            >
              {children}
            </div>
          </div>,
          host,
        )}
    </>
  );
}
