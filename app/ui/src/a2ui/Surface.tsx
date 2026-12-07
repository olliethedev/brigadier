import { useEffect, useRef, useState } from "react";
import { isA2uiAction } from "../../../shared/a2ui";
import type { A2uiAction } from "../../../shared/a2ui";
import type { A2uiDraft } from "../../../shared/a2ui-draft";
import { openLink } from "../browser/links";
import { safeLink, surfaceUpdateType } from "./bridge";
import type { SurfaceMessage, SurfaceUpdate } from "./bridge";

interface SurfaceProps extends SurfaceUpdate {
  fallback?: string;
  sessionId?: string;
  rowId?: string;
  onAction?: (action: A2uiAction) => void;
  onError?: () => void;
}

const drafts = new Map<string, A2uiDraft>();
const draftLimit = 64;
const surfacePage = new URL("./a2ui.html", document.baseURI).href;

export function A2uiSurface(props: SurfaceProps) {
  return <Frame key={JSON.stringify([props.sessionId, props.rowId, props.surfaceId])} {...props} />;
}

function Frame({ surfaceId, sessionId, rowId, messages, theme = "dark", readOnly, pending, onAction, onError, fallback }: SurfaceProps) {
  const draftKey = JSON.stringify([sessionId, rowId, surfaceId]);
  const initialDraft = useRef(drafts.get(draftKey));
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [incomplete, setIncomplete] = useState(false);
  const [height, setHeight] = useState(1);
  const settings = useRef({ onAction, onError, pending, readOnly });
  settings.current = { onAction, onError, pending, readOnly };

  useEffect(() => {
    function receive(event: MessageEvent<SurfaceMessage>) {
      if (event.source !== frame.current?.contentWindow || event.origin !== "null") return;
      const message = event.data;
      if (!message || typeof message !== "object") return;
      switch (message.type) {
        case "ready":
          clearTimeout(timeout);
          setReady(true);
          break;
        case "height":
          if (Number.isFinite(message.height) && message.height >= 1) {
            setHeight(Math.min(Math.ceil(message.height), 6000));
          }
          break;
        case "action": {
          const current = settings.current;
          if (!current.pending && !current.readOnly && isA2uiAction(message.action)) current.onAction?.(message.action);
          break;
        }
        case "draft": {
          drafts.delete(draftKey);
          if (message.draft) drafts.set(draftKey, message.draft);
          const oldest = drafts.keys().next().value;
          if (oldest && drafts.size > draftLimit) drafts.delete(oldest);
          break;
        }
        case "link": {
          const url = safeLink(message.url);
          if (url) openLink(url);
          break;
        }
        case "error":
          setIncomplete(true);
          settings.current.onError?.();
          break;
      }
    }
    window.addEventListener("message", receive);
    const timeout = setTimeout(() => setFailed(true), 12_000);
    return () => {
      window.removeEventListener("message", receive);
      clearTimeout(timeout);
    };
  }, [draftKey]);

  useEffect(() => setIncomplete(false), [messages]);

  useEffect(() => {
    if (!ready) return;
    const update = {
      type: surfaceUpdateType, surfaceId, messages, theme,
      readOnly: readOnly || !onAction, pending, draft: initialDraft.current,
    };
    frame.current?.contentWindow?.postMessage(update, "*");
  }, [ready, surfaceId, messages, theme, readOnly, pending, onAction]);

  if (failed && !ready) return <p role="status">{fallback || "The interactive reply could not load."}</p>;
  return <>
    {!ready && <p role="status" className="text-sm text-muted-foreground">Loading widget…</p>}
    <iframe
      ref={frame}
      src={surfacePage}
      sandbox="allow-scripts allow-forms"
      title="Interactive reply"
      loading="eager"
      referrerPolicy="no-referrer"
      height={height}
      className="block w-full border-0"
    />
    {incomplete && <p role="status" className="text-sm text-muted-foreground">
      {fallback || "Part of the interactive reply could not be shown."}
    </p>}
  </>;
}
