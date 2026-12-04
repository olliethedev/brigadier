import { useEffect, useReducer, useSyncExternalStore } from "react";

import { laidOver, sessionActions } from "../../../shared/session/actions";
import { sentRows } from "../../../shared/session/sent-row";
import { showToast } from "../components/toast";
import { ask } from "../daemon";
import { goingOf, uncertain } from "../session/uncertain";
import type { SessionRow } from "./words";

/* Pin, label, rename, seen, archive and restore, shown at once and settled by Rust, as the phone's [D30, D40, D58]. */
const actions = sessionActions(
  (args) => new Promise((done) => ask({ op: "run", args }, done)),
  (words, error) => showToast(words, error ? { tone: "error" } : undefined),
);
export const { pin, label, archive, restore, rename, seen } = actions;
/** Opens the open session's rename form: its `/rename` [D54]. */
export const askRename = new EventTarget();

const moving = sentRows(goingOf);
export const sendDropped = moving.dropped;

/** The rows as they show: Rust's, with each action still going laid over in order, and a send on its way. */
export function useShown(list: SessionRow[] | undefined): SessionRow[] | undefined {
  const pending = useSyncExternalStore(actions.queues.subscribe, actions.queues.get);
  const [, sent] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    const stop = uncertain.subscribe(sent);
    return () => void stop();
  }, []);
  useEffect(() => actions.caught(list), [list]);
  return laidOver(list, pending)?.map(moving.of);
}
