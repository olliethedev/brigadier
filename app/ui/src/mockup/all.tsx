// A mockup tab's All, Brigadier's pictures of a round side by side, and its zoom menu.
import { Button } from "../components/button";
import { cx } from "../components/cx";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "../components/menu";
import { Check, ChevronDown } from "../icons";
import { pictureOf, type Variant } from "../../../shared/mockup";
import type { Zoom } from "./frame";

/** The zoom menu's steps. */
const ZOOMS = [30, 50, 100, 150, 200] as const;

/** All: Brigadier's pictures side by side, each in a box of its own shape, with its name and what it tries; a click opens
 *  its sub-tab [mockup-rebuild D16 flow 14]. */
/** `stopped`: its worker was stopped, so what isn't drawn reads stopped [flow 38]. `picked`: the round's pick, read-only, the
 *  others' pictures kept, dim and marked Dismissed [flow 31, mockup-rebuild D47]. */
export function AllView({ variants, picked = null, stopped = false, onOpen }: { variants: Variant[]; picked?: string | null; stopped?: boolean; onOpen: (letter: string) => void }) {
  return (
    <div data-slot="mockup-all" className="flex min-h-0 flex-1 items-start gap-2.5 overflow-auto p-2.5">
      {variants.map((v) => {
        const picture = pictureOf(v);
        const words = v.state === "failed" ? `${v.letter} failed Brigadier’s check` : v.pending ? `Checking ${v.letter}…` : v.state === "drawing" ? `Drawing ${v.letter}…` : stopped ? "Stopped" : "Waiting";
        return (
          <button key={v.letter} type="button" aria-label={`Open ${v.letter}`} className={cx("flex min-w-0 flex-1 cursor-pointer flex-col gap-1.5 rounded-control text-start focus-visible:focus-ring", v.dismissed && "opacity-disabled")} onClick={() => onOpen(v.letter)}>
            <span className="flex min-w-0 flex-col text-sm">
              <b className="truncate">{v.name ? `${v.letter} · ${v.name}` : v.letter}</b>
              <span className="truncate text-xs text-muted-foreground">{picked ? (v.letter === picked ? "Picked" : "Dismissed") : (v.why ?? "\u00a0")}</span>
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
export function ZoomMenu({ zoom, onChange }: { zoom: Zoom; onChange: (zoom: Zoom) => void }) {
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

/** The rounds as one "Round N" menu, once they no longer fit the header beside its title and status [mockup-rebuild D62]. */
export function RoundsMenu({ count, shown, onChange }: { count: number; shown: number; onChange: (round: number) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="xs" className="shrink-0" aria-label={`Rounds: round ${shown + 1} shown`} />}>
        <span className="tabular-nums">Round {shown + 1}</span>
        <ChevronDown className="text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-mockup-menu">
        {Array.from({ length: count }, (_, i) => (
          <DropdownMenuItem key={i} onClick={() => onChange(i)}>
            <span className="flex-1 tabular-nums">Round {i + 1}</span>
            <Check className={cx("size-icon-sm", i !== shown && "invisible")} />
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
