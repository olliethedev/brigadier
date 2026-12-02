// A mockup tab's Gallery, every round on the one canvas, a row per round [mockup-rebuild D80, D82]; Single's thumbnails of
// the open variant's round [D83]; and the zoom menu.
import { Button } from "../components/button";
import { cx } from "../components/cx";
import { TooltipIconButton } from "../components/icon-button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "../components/menu";
import { Check, ChevronDown, ExclamationMarkCircle, Spinner, X } from "../icons";
import { drawn, type Mockup, over, pictureOf, type Variant } from "../../../shared/mockup";
import type { Zoom } from "./frame";
import type { MockupNote } from "./notes";
import { PinLayer } from "./pins";

/** The zoom menu's steps. */
const ZOOMS = [30, 50, 100, 150, 200] as const;

type Round = Mockup["rounds"][number];

/** "1 note", "3 notes". */
export const count = (n: number) => (n === 1 ? "1 note" : `${n} notes`);
/** "A", "A and B", "A, B and C". */
export const listed = (names: string[]) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** A variant's state word, on its card and thumbnail: Ready, Drawing, Waiting, Checking, Failed, Stopped, Dismissed,
 *  Picked · built [mockup-rebuild D13, D24, D47]. `picked`: the pick, when this is its round. */
export function stateWord(v: Variant, picked: { letter: string; built: boolean } | null, stopped: boolean): string {
  if (picked) return v.letter === picked.letter ? (picked.built ? "Picked · built" : "Picked · building") : "Dismissed";
  if (v.dismissed) return "Dismissed";
  if (v.state === "failed") return "Failed";
  if (v.pending) return "Checking";
  if (v.state === "drawing") return "Drawing";
  if (drawn(v)) return "Ready";
  return stopped ? "Stopped" : "Waiting";
}

/** "Round 3 · from your 2 notes on B · 10:42": where a round came from, and when it started. */
function roundLabel(rounds: readonly Round[], at: number): string {
  const round = rounds[at]!;
  const before = rounds[at - 1];
  const notes = (before?.sent.length ?? 0) + (before?.all?.trim() ? 1 : 0);
  const on = [...new Set(before?.sent.map((pin) => pin.variant))];
  const from = at === 0 ? "first draw" : round.from ? `More like ${round.from.letter}` : notes ? `from your ${count(notes)}${on.length ? ` on ${listed(on)}` : ""}` : null;
  const time = round.at ? new Date(round.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : null;
  return [`Round ${at + 1}`, from, time].filter(Boolean).join(" · ");
}

/** What one card, or the round it's on, may do now; the mockup view decides it as Rust allows. */
export type CardRules = {
  /** The pick, on its round. */
  picked: (round: number) => { letter: string; built: boolean } | null;
  stopped: boolean;
  /** Takes pins now, with Annotate on: the newest round's before a pick, the pick's after it [mockup-rebuild D16 flow 23, D57]. */
  takes: (round: number, v: Variant) => boolean;
  /** Its ✕, where Rust takes a dismiss or a stop: the newest round's, before a pick. */
  closable: (round: number, v: Variant) => boolean;
  /** The pins it shows: the round's unsent ones, or those sent on it. */
  pins: (round: number) => readonly MockupNote[];
  onNotes: (change: (pins: MockupNote[]) => MockupNote[]) => void;
  /** Its worker can be asked about this round's variants: Ask again, Ask for. */
  asks: (round: number) => boolean;
  /** A failed one's Ask again. */
  onAgain: (round: number, letter: string) => void;
  /** Its worker's turn ended without it: Ask for it. */
  onAsk?: ((round: number, letter: string) => void) | undefined;
  /** It's being fixed after a failed check. */
  fixing: (round: number) => boolean;
  onClose: (round: number, v: Variant) => void;
};

/** The ✕ on a card or thumbnail: stop the one drawing, dismiss the one drawn, each asked first [mockup-rebuild D13]. */
function CloseButton({ v, className, onClick, small = false }: { v: Variant; className: string; onClick: () => void; small?: boolean }) {
  const words = drawn(v) || v.state === "failed" ? `Dismiss ${v.letter}…` : `Stop drawing ${v.letter}…`;
  return (
    <TooltipIconButton tooltip={words} size={small ? "icon-xs" : "icon-round"} variant="secondary" onClick={onClick} className={cx("absolute rounded-capsule opacity-0 group-hover:opacity-100 focus-visible:opacity-100", className)}>
      <X />
    </TooltipIconButton>
  );
}

/** A card: Brigadier's picture of the variant, or what it waits on; its letter, name, state and one-line difference. With
 *  Annotate off a click opens it in Single; on, a click pins a note on it, where it takes one [mockup-rebuild D82]. */
function Card({ v, round, rules, annotate, onOpen }: { v: Variant; round: number; rules: CardRules; annotate: boolean; onOpen: () => void }) {
  const picture = pictureOf(v);
  const picked = rules.picked(round);
  const word = stateWord(v, picked, rules.stopped);
  const takes = annotate && rules.takes(round, v);
  const dim = word === "Dismissed";
  let face;
  if (v.state === "failed") {
    const error = v.checked?.errors[0];
    face = (
      <span className="flex size-full flex-col items-center justify-center gap-1.5 bg-destructive-wash p-3 text-center text-xs text-muted-foreground">
        <b className="text-sm text-destructive">{v.letter} failed Brigadier’s check</b>
        {error && <code className="line-clamp-3 font-mono break-words">{error}</code>}
        {rules.fixing(round) && !over(v) ? (
          <span className="shimmer">Its worker is fixing it…</span>
        ) : (
          rules.asks(round) && (
            <Button variant="outline" size="xs" onClick={() => rules.onAgain(round, v.letter)}>
              Ask again
            </Button>
          )
        )}
      </span>
    );
  } else if (picture && (drawn(v) || v.dismissed || picked)) {
    face = <img src={picture} alt={`${v.letter}, Brigadier’s picture`} draggable={false} className={cx("size-full bg-mockup-shot object-cover object-top select-none", dim && "opacity-disabled")} />;
  } else {
    const ask = !drawn(v) && !v.pending && v.state !== "drawing" && rules.asks(round) && rules.onAsk;
    face = (
      <span className="flex size-full flex-col items-center justify-center gap-2 bg-fill-subtle text-sm text-muted-foreground">
        {v.state === "drawing" && <Spinner className="size-icon-sm animate-spin motion-reduce:animate-none" />}
        <span className={cx((v.state === "drawing" || v.pending) && "shimmer")}>{v.pending ? `Checking ${v.letter}…` : v.state === "drawing" ? `Drawing ${v.letter}…` : ask ? `${v.letter} wasn’t drawn` : rules.stopped ? "Stopped" : "Waits its turn"}</span>
        {ask && (
          <Button variant="outline" size="xs" onClick={() => rules.onAsk?.(round, v.letter)}>
            Ask for {v.letter}
          </Button>
        )}
      </span>
    );
  }
  const pins = rules.pins(round).filter((pin) => pin.variant === v.letter);
  return (
    <div data-slot="mockup-card" className="group relative flex w-56 min-w-0 shrink-0 flex-col gap-2">
      <div className={cx("relative aspect-16/10 rounded-control border border-border", pins.length > 0 && annotate && "outline-2 outline-mockup-pin")}>
        {/* A picture to open, while it isn't taking a pin; a drag on it pans the canvas. Only the picture is clipped: a pin's field reaches past the card. */}
        <div className="size-full overflow-hidden rounded-control">
          {takes || v.state === "failed" || (!drawn(v) && !(v.dismissed && picture)) ? face : (
            <button type="button" data-pan aria-label={`Open ${v.letter} in Single`} className="block size-full cursor-pointer focus-visible:focus-ring" onClick={onOpen}>
              {face}
            </button>
          )}
        </div>
        {(takes || (annotate && pins.length > 0)) && <PinLayer variant={v.letter} picture={picture ?? undefined} notes={rules.pins(round)} pointing={takes} onNotes={takes ? rules.onNotes : undefined} />}
        {rules.closable(round, v) && !annotate && <CloseButton v={v} className="end-1.5 top-1.5" onClick={() => rules.onClose(round, v)} />}
      </div>
      <div className="flex min-w-0 flex-col text-sm">
        <span className="flex min-w-0 items-center gap-1.5">
          <b className="shrink-0">{v.letter}</b>
          <span className="min-w-0 truncate">{v.name}</span>
          <span className={cx("ms-auto flex shrink-0 items-center gap-1 text-xs", word === "Failed" ? "text-destructive" : word.startsWith("Picked") ? "text-success" : "text-muted-foreground")}>
            {word === "Drawing" && <Spinner className="size-icon-xs animate-spin motion-reduce:animate-none" />}
            {word === "Failed" && <span aria-hidden className="size-1.5 rounded-capsule bg-destructive" />}
            {word === "Picked · built" && <Check className="size-icon-xs" />}
            {word}
          </span>
        </span>
        <span className="truncate text-xs text-muted-foreground">{v.why ?? " "}</span>
      </div>
    </div>
  );
}

/** Every round shown, oldest first: the newest sits at the canvas's bottom, in view as the tab opens [mockup-rebuild D80]. */
/** A variant closed with its ✕ leaves the canvas [mockup-rebuild D94]; one dismissed before this round drew it has nothing to show here. */
export const shown = (v: Variant) => !v.closed && (v.state !== "dropped" || Boolean(pictureOf(v)));

export function Gallery({ rounds, rules, annotate, onOpen }: { rounds: readonly Round[]; rules: CardRules; annotate: boolean; onOpen: (round: number, letter: string) => void }) {
  return (
    <div data-slot="mockup-gallery" className="my-auto flex flex-col gap-8 self-center p-6">
      {rounds.map((round, r) => (
        <section key={r} aria-label={`Round ${r + 1}`} className="flex flex-col gap-2">
          <p className="text-xs text-muted-foreground">{roundLabel(rounds, r)}</p>
          <div className="flex gap-3.5">
            {round.variants.filter(shown).map((v) => (
              <Card key={v.letter} v={v} round={r} rules={rules} annotate={annotate} onOpen={() => onOpen(r, v.letter)} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

/** Single's thumbnails down the left: the open variant's round, each with its state; ✕ as on its card [mockup-rebuild D83]. */
export function Thumbs({ round, variants, open, rules, onOpen }: { round: number; variants: readonly Variant[]; open: string; rules: CardRules; onOpen: (letter: string) => void }) {
  const picked = rules.picked(round);
  return (
    <nav aria-label={`Round ${round + 1}`} className="flex w-20 shrink-0 flex-col gap-3 overflow-y-auto px-2.5 py-1">
      {variants.filter(shown).map((v) => {
        const word = stateWord(v, picked, rules.stopped);
        const picture = pictureOf(v);
        return (
          <div key={v.letter} className="group relative">
            <button type="button" aria-current={v.letter === open || undefined} className="flex w-full cursor-pointer flex-col items-center gap-1 rounded-control focus-visible:focus-ring" onClick={() => onOpen(v.letter)}>
              <span className={cx("flex aspect-16/10 w-full items-center justify-center overflow-hidden rounded-sm border bg-fill-subtle", v.letter === open ? "border-foreground outline-1 outline-foreground" : "border-border", v.state === "failed" && "bg-destructive-wash")}>
                {v.state === "failed" ? (
                  <ExclamationMarkCircle className="size-icon-sm text-destructive" />
                ) : picture && (drawn(v) || word === "Dismissed" || picked) ? (
                  <img src={picture} alt="" draggable={false} className={cx("size-full object-cover object-top select-none", word === "Dismissed" && "opacity-disabled")} />
                ) : (
                  v.state === "drawing" && <Spinner className="size-icon-sm animate-spin text-muted-foreground motion-reduce:animate-none" />
                )}
              </span>
              <span className={cx("max-w-full truncate text-2xs", v.letter === open ? "text-foreground" : "text-muted-foreground")}>{word === "Ready" ? v.letter : `${v.letter} · ${word}`}</span>
            </button>
            {rules.closable(round, v) && <CloseButton v={v} small className="-end-1 -top-1" onClick={() => rules.onClose(round, v)} />}
          </div>
        );
      })}
    </nav>
  );
}

/** The zoom menu: its steps and Zoom to fit; the canvas also zooms by pinch or ⌘-scroll. */
export function ZoomMenu({ zoom, onChange }: { zoom: Zoom; onChange: (zoom: Zoom) => void }) {
  const row = (label: string, chosen: boolean, value: Zoom) => (
    <DropdownMenuItem key={label} onClick={() => onChange(value)}>
      <span className="flex-1">{label}</span>
      <Check className={cx("size-icon-sm", !chosen && "invisible")} />
    </DropdownMenuItem>
  );
  // Fit is the canvas at its own size: 100%.
  const shown = zoom === "fit" ? 100 : zoom;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="soft" size="xs" aria-label={`Zoom: ${shown}%`} />}>
        <span className="tabular-nums">{shown}%</span>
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
