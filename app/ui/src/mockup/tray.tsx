// The tray under the frames, always there [D2055]: every unsent note with its variant and a ✕ each, the
// note for all variants (proposed, w13), Send ⌘↩ with Retry on a failure, Use's confirm, and what a stopped worker,
// or an older round leaves to do.
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { followLayout } from "../browser/follow";

import { Button } from "../components/button";
import { Input } from "../components/input";
import { Kbd } from "../components/kbd";
import { ChevronDown, Pencil, X } from "../icons";
import { keysOf } from "../shortcuts";
import { markerNumber, type MockupNote, noteCount, type Notes } from "./notes";
import { Marker } from "./pins";

const LINE = "flex min-w-0 items-center gap-2";

export type Send = "idle" | "sending" | "failed";

/** "1 note", "3 notes". */
const count = (n: number) => (n === 1 ? "1 note" : `${n} notes`);
/** "A", "A and B", "A, B and C". */
const listed = (names: string[]) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** One note in the tray: its pin's number, variant and words, with ✎ and ✕. */
function NoteChip({ note, number, onChange, onRemove }: { note: MockupNote; number: number; onChange?: (text: string) => void; onRemove?: () => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(note.text);
  return (
    <li className="flex min-w-0 items-center gap-1.5 rounded-control bg-card px-2 py-1 text-xs">
      <Marker small number={number} label={`Comment ${number}`} />
      <b className="shrink-0">{note.variant}</b>
      {editing && onChange ? (
        <form
          className="min-w-0 flex-1"
          onSubmit={(event) => { event.preventDefault(); if (text.trim()) onChange(text.trim()); setEditing(false); }}
        >
          <input
            autoFocus
            aria-label="Comment"
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); setText(note.text); setEditing(false); } }}
            onBlur={() => setEditing(false)}
            className="w-full bg-transparent outline-none"
          />
        </form>
      ) : (
        <span className="min-w-0 flex-1 truncate">· {note.text}</span>
      )}
      {onChange && !editing && (
        <Button variant="ghost" size="icon-xs" aria-label={`Edit comment ${number}`} onClick={() => { setText(note.text); setEditing(true); }}>
          <Pencil />
        </Button>
      )}
      {onRemove && (
        <Button variant="ghost" size="icon-xs" aria-label={`Remove comment ${number}`} onClick={onRemove}>
          <X />
        </Button>
      )}
    </li>
  );
}

/** The notes as a list, editable unless `fixed`. */
function NoteList({ notes, onNotes }: { notes: Notes; onNotes?: (notes: Notes) => void }) {
  if (!notes.pins.length) return null;
  return (
    <ul className="flex max-h-28 flex-col gap-1 overflow-y-auto">
      {notes.pins.map((note) => (
        <NoteChip
          key={note.id}
          note={note}
          number={markerNumber(notes.pins, note)}
          onChange={onNotes && ((text) => onNotes({ ...notes, pins: notes.pins.map((each) => (each.id === note.id ? { ...each, text } : each)) }))}
          onRemove={onNotes && (() => onNotes({ ...notes, pins: notes.pins.filter((each) => each.id !== note.id) }))}
        />
      ))}
    </ul>
  );
}

export function Tray({
  notes,
  onNotes,
  send,
  only,
  round,
  hint,
  confirm,
  stopped,
  older,
  answered,
  onSend,
  onBuild,
  onCancel,
  onNewest,
  onEarlier,
}: {
  notes: Notes;
  onNotes: (notes: Notes) => void;
  send: Send;
  /** The one variant in view, whose the typed note is; null: it's for all. */
  only: string | null;
  /** The round the notes start: the newest's next; null once picked, when notes fix the pick and start none. */
  round: number | null;
  /** The line with no notes yet. */
  hint: string | null;
  /** Use's confirm: the picked variant and the others, whose code goes. */
  confirm: { letter: string; others: string[] } | null;
  stopped: boolean;
  /** An older round shown, read-only: its number. */
  older: number | null;
  /** How many notes the newest round took up, from the round before. */
  answered: number;
  onSend: () => void;
  onBuild: () => void;
  onCancel: () => void;
  onNewest: () => void;
  onEarlier: () => void;
}) {
  const unsent = noteCount(notes);
  // Folded, the notes' card leaves the page's bottom in view.
  const [folded, setFolded] = useState(false);
  const tray = useRef<HTMLDivElement>(null);
  // The tray's box in the window while it shows: the notes' card rises from its top edge.
  const [edge, setEdge] = useState<DOMRect | null>(null);
  useEffect(() => {
    const element = tray.current;
    if (!element) return;
    let placed = "";
    return followLayout(
      () => [element],
      () => {
        const r = element.getBoundingClientRect();
        const next = !element.closest("[inert]") && element.checkVisibility({ visibilityProperty: true }) && r.width > 0 ? r : null;
        const key = JSON.stringify(next);
        if (key !== placed) {
          placed = key;
          setEdge(next);
        }
      },
    );
  }, []);
  const keys = <Kbd variant="chip">{keysOf("mockup-send")[0]}</Kbd>;
  let body: ReactNode;
  if (confirm) {
    // "Build B into the app? A and C are dismissed." [flow 30]
    const gone = confirm.others.length ? `${listed(confirm.others)} ${confirm.others.length === 1 ? "is" : "are"} dismissed.` : "";
    const how = stopped ? ` Your session builds it, as its worker was stopped.` : "";
    const going = unsent ? ` ${unsent === 1 ? "1 unsent note goes" : `${unsent} unsent notes go`} with it.` : "";
    body = (
      <>
        <div className={LINE}>
          <b className="shrink-0">Build {confirm.letter} into the app?</b>
          <span className="min-w-0 truncate text-muted-foreground">{(gone + how + going).trim()}</span>
        </div>
        <NoteList notes={notes} onNotes={onNotes} />
        <div className={LINE}>
          <span className="flex-1" />
          <Button variant="outline" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button size="sm" onClick={onBuild}>
            Build {confirm.letter} {keys}
          </Button>
        </div>
      </>
    );
  } else if (older !== null) {
    body = (
      <div className={LINE}>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">Round {older}, as it was. Its notes went with round {older + 1}.</span>
        <Button variant="link-blue" size="inline" onClick={onNewest}>
          Show the newest
        </Button>
      </div>
    );
  } else if (stopped) {
    body = (
      <>
        <span className="text-muted-foreground">This mockup’s worker was stopped. Notes can’t be sent.</span>
        <NoteList notes={notes} onNotes={onNotes} />
      </>
    );
  } else {
    const label = send === "failed" ? "Couldn’t send · Retry" : send === "sending" ? "Sending…" : unsent ? `Send ${count(unsent)}` : "Send notes";
    body = (
      <>
        {/* Over the frame's bottom, so the page never moves under its pins [mockup-rebuild D69]; at the body's end, as a
            served page shows through a hole in the app (browser/hole.ts), and the page stays live around it. */}
        {notes.pins.length > 0 &&
          edge &&
          createPortal(
            <div className="mockup-over pointer-events-none fixed" data-left={edge.left} data-top={edge.top} data-width={edge.width} data-height={0}>
              <div
                data-slot="mockup-notes"
                data-above-page
                className="pointer-events-auto absolute inset-x-3 bottom-full mb-2 flex flex-col gap-1.5 rounded-xl bg-popover p-2 text-sm shadow-mockup-control"
              >
                <div className={LINE}>
                  <span className="flex-1 text-2xs tracking-wide text-muted-foreground uppercase">{count(unsent)} {round ? `for round ${round}` : `for ${only ?? "the pick"}`}</span>
                  <Button variant="ghost" size="icon-xs" aria-label={folded ? "Show notes" : "Fold notes"} aria-expanded={!folded} onClick={() => setFolded(!folded)}>
                    <ChevronDown className={folded ? "rotate-180" : undefined} />
                  </Button>
                </div>
                {!folded && <NoteList notes={notes} onNotes={send === "sending" ? undefined : onNotes} />}
              </div>
            </div>,
            document.body,
          )}
        <div className={LINE}>
          {!notes.pins.length && answered > 0 && (
            <>
              <span className="shrink-0 text-muted-foreground">Round {(round ?? 1) - 1} answered {count(answered)}.</span>
              <Button variant="link-blue" size="inline" onClick={onEarlier}>
                See them
              </Button>
            </>
          )}
          {!notes.pins.length && !answered && hint && <span className="min-w-0 truncate text-muted-foreground">{hint}</span>}
          <span className="flex-1" />
          {only && notes.all.trim() && <b className="shrink-0">{only}</b>}
          <div className="w-56 min-w-0 shrink">
            <Input
              aria-label={only ? `Note for ${only}` : "Note for the next round, on all variants"}
              placeholder={only ? `Note for ${only}…` : "Note for the next round…"}
              value={notes.all}
              disabled={send === "sending"}
              onValueChange={(all) => onNotes({ ...notes, all })}
            />
          </div>
          <Button variant={send === "failed" ? "soft-destructive" : "default"} size="sm" disabled={!unsent || send === "sending"} onClick={onSend}>
            {label} {send !== "sending" && keys}
          </Button>
        </div>
      </>
    );
  }
  return <div ref={tray} className="relative flex shrink-0 flex-col gap-1.5 border-t border-divider bg-background px-3 py-2 text-sm">{body}</div>;
}
