import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { View } from "react-native";
import { a2uiActionArgs, isA2uiAction } from "../../../../app/shared/a2ui";
import type { A2uiDraft } from "../../../../app/shared/a2ui-draft";
import type { Item } from "../../../../app/shared/thread";
import { A2UIView } from "../../../modules/a2ui";
import { openLink } from "../../browser/links";
import { forMac } from "../../compose/state";
import { macNow } from "../../link";
import { lists, thread } from "../../mac/mac";
import { refusal } from "../../powers/powers";
import { space } from "../../theme";
import { Markdown } from "../Markdown";
import { ErrorLine } from "./parts";

// The list can unmount offscreen web views. Keep recent edits in memory for this device's next mount.
const drafts = new Map<string, A2uiDraft>();
const MAX_DRAFTS = 64;

function isDraft(value: unknown): value is A2uiDraft {
  if (!value || typeof value !== "object" || !("operationCount" in value) || !("edits" in value)) return false;
  return Number.isSafeInteger(value.operationCount) && Array.isArray(value.edits) && value.edits.every((edit) =>
    edit && typeof edit === "object" && typeof edit.path === "string" && edit.path.startsWith("/") && Object.hasOwn(edit, "value")
  );
}

export function A2uiRow({ item, session, mac }: { item: Extract<Item, { kind: "a2ui" }>; session?: string; mac?: string }) {
  const live = useSyncExternalStore(thread.subscribe, () => thread.get()?.id === session && thread.get()?.status === "ready");
  const ready = useSyncExternalStore(lists.subscribe, () => lists.get().ready && lists.get().mac === mac);
  const readOnly = item.inherited === true || !mac || !ready || !live;
  const sending = useRef(false);
  const [pending, setPending] = useState(false);
  const [height, setHeight] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<typeof item.messages>();
  const { surfaceId, messages } = item;
  const draftKey = JSON.stringify([mac, session, item.turnId, surfaceId]);
  const [saved] = useState(() => drafts.get(draftKey));
  const draft = saved?.operationCount === messages.length ? saved : undefined;
  const input = useMemo(() => JSON.stringify({ surfaceId, messages, theme: "dark", readOnly, pending, draft }), [surfaceId, messages, readOnly, pending, draft]);

  const stillHere = () => macNow() === mac && thread.get()?.id === session;
  const remember = (value: unknown) => {
    if (!session || !mac || item.inherited) return;
    if (value === null) {
      drafts.delete(draftKey);
    } else if (isDraft(value)) {
      drafts.delete(draftKey);
      drafts.set(draftKey, value);
      if (drafts.size > MAX_DRAFTS) drafts.delete(drafts.keys().next().value!);
    }
  };
  const submit = async (action: unknown) => {
    if (!session || !mac || readOnly || sending.current || !stillHere() || !isA2uiAction(action)) return;
    sending.current = true;
    setPending(true);
    setError(null);
    try {
      const reply = await forMac(mac).run(a2uiActionArgs(session, surfaceId, action));
      if (!reply.ok) setError(reply.error === "closed" ? "Your action may not have reached your computer" : refusal(reply));
    } catch {
      setError("Your action may not have reached your computer");
    } finally {
      sending.current = false;
      setPending(false);
    }
  };

  if (failed === messages) {
    return item.fallback ? <Markdown text={item.fallback} keep={item.id} /> : <ErrorLine error="This widget couldn’t be shown" />;
  }

  return (
    <View style={{ gap: space(1.5) }}>
      <A2UIView
        input={input}
        style={{ height }}
        onHeight={({ nativeEvent }) => setHeight(Math.max(1, nativeEvent.height))}
        onAction={({ nativeEvent }) => void submit(nativeEvent.action)}
        onDraft={({ nativeEvent }) => remember(nativeEvent.draft)}
        onLink={({ nativeEvent }) => { if (session && stillHere()) openLink(nativeEvent.url, session); }}
        onError={() => setFailed(messages)}
      />
      <ErrorLine error={error} />
    </View>
  );
}
