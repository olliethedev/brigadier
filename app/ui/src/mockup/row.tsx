// How the mockup shows outside its tab: a row in the chat at each moment, with Open [mockup-rebuild D46], and the tab's icon, the
// busy spinner only while a round draws or the pick is wired in, told to screen readers after its title (the old tab's).
import { StateDot } from "../components/state-dot";
import { ROW } from "../components/thread/activity-row";
import { ImageSquare, Spinner } from "../icons";

/** "▣ You picked C · Open": one moment of the mockup, frozen; Open brings its tab to the front. */
export function MockupRow({ text, onOpen }: { text: string; /** None: its worker was deleted, there is nothing to open. */ onOpen?: () => void }) {
  return (
    <p className={ROW}>
      <ImageSquare className="size-icon-sm shrink-0" />
      <span className="min-w-0 truncate">
        {text}
        {onOpen && " ·"}
      </span>
      {onOpen && (
        <button type="button" className="shrink-0 cursor-pointer rounded-control text-link hover:underline focus-visible:focus-ring" onClick={onOpen}>
          Open
        </button>
      )}
    </p>
  );
}

/** A mockup tab's or sub-tab's icon: the spinner while busy, as a running row shows; a red dot on a failure; the blue dot
 *  while its news is unseen, as a row's reply [mockup-rebuild D16 flow 11, 12]. */
export function MockupTabIcon({ busy, unread = false, failed = false }: { busy: boolean; unread?: boolean; failed?: boolean }) {
  if (busy) return <Spinner data-slot="mockup-tab-busy" className="size-icon-sm shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none" />;
  if (failed) return <StateDot tone="failed" label="Failed" />;
  return unread ? <StateDot tone="unread" label="New in the mockup" /> : <ImageSquare className="size-icon-sm shrink-0" />;
}

/** Says a mockup's tab is busy to assistive tech, after its title. */
export function MockupTabStatus({ busy, building }: { busy: boolean; building: boolean }) {
  return busy ? <span className="sr-only">{building ? ", being built into the app" : ", building"}</span> : null;
}
