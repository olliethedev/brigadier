// One variant beside the others: its name, reason and Use, over its live frame [D2066], with the old tab's image
// states per frame: waiting, drawing, loading, and a page that won't load with Retry and its screenshot [D2055].
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Button } from "../components/button";
import { cx } from "../components/cx";
import { followLayout } from "../browser/follow";
import { ImageSquare } from "../icons";
import { drawn, type Load, over, pictureOf, type Variant } from "../../../shared/mockup";
import type { MockupNote } from "./notes";
import { PinLayer } from "./pins";

/** "fit", or a zoom in percent. */
export type Zoom = "fit" | number;

/** Draws a variant's live page at `url`, or the real screen's (`key` "real"). */
/** `round`: the round the column shows, 1-based; 0 for none of the record's (the real screen). */
export type PageOf = (key: string, url: string, zoom: Zoom, round?: number) => ReactNode;

/** The center of an empty or busy frame. */
const MIDDLE = "flex size-full flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground";

export function VariantColumn({
  bare = false,
  variant,
  label,
  why,
  drawing,
  stopped = false,
  fixing = false,
  load,
  zoom,
  page,
  notes,
  pointing,
  onNotes,
  use,
  picked,
  dim,
  onName,
  onOpen,
  onAsk,
  onAgain,
  onRetry,
}: {
  /** Its sub-tab's whole page, no name row: the tab's line has its name and controls. */
  bare?: boolean;
  variant: Variant;
  /** "A · Roomy", or "B · Real" in the compare. */
  label: string;
  why?: string | null;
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
  onNotes?: (change: (pins: MockupNote[]) => MockupNote[]) => void;
  /** Its Use button, where it takes one. */
  use?: { onClick: () => void; primary: boolean; } | null;
  picked: boolean;
  dim: boolean;
  /** Its name, pressed: this variant alone. */
  onName?: () => void;
  /** Its picture, pressed: this variant alone, live. Given, a variant with a screenshot shows it, not its page. */
  onOpen?: () => void;
  /** Its worker's turn ended without it: Ask for it. */
  onAsk?: () => void;
  /** It failed Brigadier's check and nothing fixes it now: Ask again. */
  onAgain?: () => void;
  onRetry: () => void;
}) {
  const [shot, setShot] = useState(false);
  // Loads are kept by letter: a new page or round (this column's key) tries its page afresh, not failed from the last.
  useEffect(() => {
    if (load === "failed") onRetry();
  }, []);
  const letter = variant.letter;
  // A screenshot with no page to open shows as it did, not as a picture to click.
  const shotUrl = pictureOf(variant);
  const picture = Boolean(onOpen && shotUrl && variant.url && drawn(variant));
  // A checked page that stopped loading since, in its frame or Retry's check [flow 18].
  const wontLoad = drawn(variant) && (load === "failed" || variant.live?.state === "failed");
  const live = Boolean(variant.url && !shot && !picture && !wontLoad);
  let content: ReactNode;
  if (variant.state === "failed") {
    const error = variant.checked?.errors[0];
    content = (
      <div role="alert" className={MIDDLE}>
        <span className="text-destructive">{letter} failed Brigadier’s check</span>
        {error && <span className="line-clamp-3 max-w-prose text-xs break-words">{error}</span>}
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
  } else if (picture) {
    content = (
      <button type="button" aria-label={`Open ${label} live`} className="size-full cursor-pointer bg-mockup-shot focus-visible:focus-ring" onClick={onOpen}>
        <img src={shotUrl ?? ""} alt="" draggable={false} className="size-full object-contain object-top select-none" />
      </button>
    );
  } else if (!drawn(variant)) {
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
    // The page stays mounted while it loads, so it can finish; the loading line covers it.
    content = (
      <>
        {page(letter, variant.url, zoom)}
        {load === "loading" && <div role="status" className={cx(MIDDLE, "absolute inset-0 bg-background")}><span className="shimmer">Loading {letter}…</span></div>}
      </>
    );
  } else {
    content = (
      <img src={shotUrl ?? ""} alt={`${label}, its picture`} draggable={false} className="size-full object-contain object-top select-none" />
    );
  }
  const pins = drawn(variant) && <PinLayer variant={letter} url={live ? (variant.url ?? undefined) : undefined} notes={notes} pointing={pointing && !picture} onNotes={onNotes} />;
  return (
    <div data-slot="mockup-variant" className="flex min-w-0 flex-1 flex-col gap-1.5">
      {!bare && <div className="flex h-control-sm min-w-0 items-center gap-1.5 text-sm">
        {onName ? (
          <button type="button" className="shrink-0 cursor-pointer rounded-control font-semibold whitespace-nowrap hover:text-foreground focus-visible:focus-ring" onClick={onName}>
            {label}
          </button>
        ) : (
          <span className="shrink-0 font-semibold whitespace-nowrap">{label}</span>
        )}
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{why}</span>
        {use && (
          <Button variant={use.primary ? "default" : "soft"} size="xs" onClick={use.onClick}>
            Use {letter}
          </Button>
        )}
      </div>}
      <div data-slot="mockup-frame" className={cx("relative min-h-0 flex-1 overflow-hidden rounded-control border border-border bg-background", picked && "outline-2 outline-primary", dim && "opacity-40")}>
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
          <div className="mockup-over pointer-events-none fixed overflow-hidden" data-left={rect.stage.left} data-top={rect.stage.top} data-width={rect.stage.width} data-height={rect.stage.height}>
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
