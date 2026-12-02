// Native action sheets, text prompts and confirms: Android can replace this file without changing the callers. A prompt
// or a confirm is the app's own glass sheet (Asks.tsx draws what's asked here) [D144 D150].
import { ActionSheetIOS } from "react-native";
import { store } from "../../app/shared/store";
import type { ConfirmRow } from "./act/Confirm";

/** What a confirm asks: its question, what it acts on and what changes, its one button. */
export type Asked = { title: string; body?: string; shown?: string; rows?: readonly ConfirmRow[]; note?: string; confirm: string; destructive?: boolean };
type Ask = { kind: "text"; title: string; initial?: string; message?: string; confirm?: string; done: (value: string | null) => void } | ({ kind: "confirm"; done: (ok: boolean) => void } & Asked);
/** The one prompt or confirm up (`id` tells one from the next); a new one cancels it. */
export const asking = store<(Ask & { id: number }) | null>(null);
let asked = 0;
const ask = (next: Ask) => {
  const was = asking.get();
  asking.set({ ...next, id: ++asked });
  if (was) was.kind === "text" ? was.done(null) : was.done(false);
};

type Options = { message?: string; destructiveButtonIndex?: number; disabledButtonIndices?: number[]; selected?: number };

/** The option's original index, or null on Cancel. */
export function choose(title: string | undefined, options: string[], { selected, ...details }: Options = {}): Promise<number | null> {
  return new Promise((resolve) => ActionSheetIOS.showActionSheetWithOptions({
    ...details,
    title,
    options: [...options.map((label, at) => at === selected ? `✓ ${label}` : label), "Cancel"],
    cancelButtonIndex: options.length,
  }, (at) => resolve(at === options.length ? null : at)));
}

/** The entered text (including empty), or null on cancel; `confirm`, its button, Save when none. */
export function askText(title: string, initial?: string, { message, confirm }: { message?: string; confirm?: string } = {}): Promise<string | null> {
  return new Promise((done) => ask({ kind: "text", title, initial, message, confirm, done }));
}

/** True once its button is tapped; false on ✕ or a drag down. */
export function confirm(asked: Asked): Promise<boolean> {
  return new Promise((done) => ask({ kind: "confirm", ...asked, done }));
}
