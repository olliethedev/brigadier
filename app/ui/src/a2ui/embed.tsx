import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { AbstractAgent } from "@ag-ui/client";
import { CopilotKitProvider } from "@copilotkit/react-core/v2";
import { GenerativeUISurface, useGenerativeUIRuntime } from "@copilotkit/react-core/v2/generative-ui";
import { type A2UIOperation, getOperationSurfaceId, randomUUID } from "@copilotkit/shared";
import { type GenerativeUITheme } from "@copilotkit/react-core/v2/generative-ui";
import { EMPTY } from "rxjs";
import { catalog, catalogId } from "./catalog";
import { safeLink, surfaceUpdateType } from "./bridge";
import type { A2uiAction } from "../../../shared/a2ui";
import type { A2uiDraft } from "../../../shared/a2ui-draft";
import type { SurfaceMessage, SurfaceUpdate } from "./bridge";
import "./embed.css";

declare global {
  interface Window {
    brigadierA2ui?: { update(update: SurfaceUpdate): void };
    ReactNativeWebView?: { postMessage(message: string): void };
  }
}

const mount = document.getElementById("root")!;

function emit(message: SurfaceMessage) {
  if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(message));
  else if (window.parent !== window) window.parent.postMessage(message, "*");
}

// Standard controls which open a link use window.open. Hand it back to the
// app only during an explicit user gesture, like ordinary anchors.
window.open = (value) => {
  const url = safeLink(value);
  if (url && navigator.userActivation?.isActive) emit({ type: "link", url });
  return null;
};
document.addEventListener("click", (event) => {
  const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
  if (event.defaultPrevented || !link) return;
  event.preventDefault();
  const url = safeLink(link.getAttribute("href"));
  if (url && event.isTrusted) emit({ type: "link", url });
});

class OfflineAgent extends AbstractAgent {
  run() { return EMPTY; }
}
const agents = { default: new OfflineAgent() };
const theme: GenerativeUITheme = {
  "--a2ui-font-family": "system-ui, sans-serif",
  "--a2ui-color-surface": "var(--card)",
  "--a2ui-color-surface-secondary": "var(--muted)",
  "--a2ui-color-surface-elevated": "var(--popover)",
  "--a2ui-color-surface-soft": "var(--accent)",
  "--a2ui-color-panel": "var(--card)",
  "--a2ui-color-border-default": "var(--border)",
  "--a2ui-color-border-subtle": "var(--border)",
  "--a2ui-color-border-strong": "var(--input)",
  "--a2ui-color-text-default": "var(--foreground)",
  "--a2ui-color-text-secondary": "var(--muted-foreground)",
  "--a2ui-color-accent": "var(--link)",
  "--a2ui-color-on-accent": "var(--card)",
  "--a2ui-radius-lg": "var(--radius)",
};
const configuration = {
  ui: catalog,
  theme,
  errorBoundary: { onError: () => emit({ type: "error" }) },
};

function sameJson(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  const a = left as Record<string, unknown>;
  const b = right as Record<string, unknown>;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) =>
    Object.hasOwn(b, key) && sameJson(a[key], b[key]));
}

type DraftEdits = Map<string, unknown>;

function reportDraft(edits: DraftEdits, operationCount: number) {
  emit({
    type: "draft",
    draft: edits.size > 0 ? {
      operationCount, edits: Array.from(edits, ([path, value]) => ({ path, value })),
    } : null,
  });
}

function RenderSurface({ surfaceId, messages, readOnly, pending, edits }: SurfaceUpdate & { edits: DraftEdits }) {
  const runtime = useGenerativeUIRuntime();
  const latest = useRef({ messages, readOnly, pending });
  latest.current = { messages, readOnly, pending };
  const restored = useRef(false);

  useLayoutEffect(() => {
    if (!runtime) return;
    const previous = runtime.forwardEvent;
    const manager = runtime.manager;
    const setOwned = manager.setOwnedValue;
    manager.setOwnedValue = function (key, path, value) {
      setOwned.call(this, key, path, value);
      edits.set(path, value === undefined ? null : structuredClone(value));
      reportDraft(edits, latest.current.messages.length);
    };
    runtime.forwardEvent = async (event) => {
      const current = latest.current;
      if (event.surfaceId === surfaceId && !current.readOnly && !current.pending && navigator.userActivation?.isActive) {
        const action: A2uiAction & { userMessage?: string } = {
          id: randomUUID(),
          name: event.name,
          source: event.componentId,
          context: event.context,
          ...(event.userMessage !== undefined && { userMessage: event.userMessage }),
        };
        emit({ type: "action", action });
      }
      return { ok: true, result: undefined };
    };
    return () => {
      runtime.forwardEvent = previous;
      manager.setOwnedValue = setOwned;
    };
  }, [runtime, surfaceId, edits]);

  useLayoutEffect(() => {
    if (!runtime || !messages.length) return;
    try {
      const operations = messages as A2UIOperation[];
      if (operations.some((operation) => operation?.version !== "1.0" ||
        getOperationSurfaceId(operation) !== surfaceId)) {
        emit({ type: "error" });
        return;
      }
      const { manager } = runtime;
      manager.setActiveThread(surfaceId);
      manager.ingest(surfaceId, undefined, {
        surfaceId,
        catalogId,
        target: surfaceId,
        operations,
        status: "streaming",
        rejected: [],
      });
      if (!restored.current) {
        restored.current = true;
        const key = manager.getSurface(surfaceId, surfaceId)?.key;
        if (key) {
          for (const [path, value] of edits) manager.setOwnedValue(key, path, value);
        }
      }
    } catch {
      emit({ type: "error" });
    }
  }, [runtime, messages, surfaceId, edits]);

  return <fieldset className="min-w-0" disabled={readOnly || pending}>
    <GenerativeUISurface id={surfaceId} autoScroll={false} />
  </fieldset>;
}

function App() {
  const [surface, setSurface] = useState<SurfaceUpdate>();
  const [revision, setRevision] = useState(0);
  const edits = useRef<DraftEdits>(new Map());
  const previous = useRef<SurfaceUpdate>(undefined);
  useEffect(() => {
    function update(next: SurfaceUpdate) {
      if (!next || typeof next.surfaceId !== "string" || !Array.isArray(next.messages)) return;
      const before = previous.current;
      if (before?.surfaceId !== next.surfaceId) {
        edits.current = new Map();
        const initial: A2uiDraft | null | undefined = next.draft;
        if (initial?.operationCount === next.messages.length) {
          for (const { path, value } of initial.edits) edits.current.set(path, value);
        }
      } else {
        let acknowledged = false;
        for (const message of next.messages.slice(before.messages.length)) {
          if (!message || typeof message !== "object" || !("updateDataModel" in message)) continue;
          const operation = message as Extract<A2UIOperation, { updateDataModel: unknown }>;
          if (!operation.updateDataModel || typeof operation.updateDataModel !== "object") continue;
          const { path = "/", value } = operation.updateDataModel;
          if (edits.current.has(path) && sameJson(value ?? null, edits.current.get(path))) {
            edits.current.delete(path);
            acknowledged = true;
          }
        }
        if (acknowledged) setRevision((value) => value + 1);
      }
      previous.current = next;
      if (edits.current.size > 0 || before?.messages.length !== next.messages.length) {
        reportDraft(edits.current, next.messages.length);
      }
      document.documentElement.classList.toggle("dark", next.theme !== "light");
      setSurface(next);
    }
    function receive(event: MessageEvent) {
      if (event.source === window.parent && event.data?.type === surfaceUpdateType) update(event.data);
    }
    window.brigadierA2ui = { update };
    window.addEventListener("message", receive);
    let previousHeight = 0;
    let measureFrame = 0;
    function measure() {
      cancelAnimationFrame(measureFrame);
      measureFrame = requestAnimationFrame(() => {
        // Dialogs and popovers use portals which are outside the measured
        // surface. Give their view room inside the embedded scrolling area.
        const dialog = document.querySelector('[role="dialog"], [aria-modal="true"]');
        const popover = document.querySelector("[data-radix-popper-content-wrapper]");
        const height = Math.max(
          Math.ceil(mount.getBoundingClientRect().height),
          dialog ? 400 : popover ? 280 : 1,
        );
        if (height !== previousHeight) emit({ type: "height", height });
        previousHeight = height;
      });
    }
    const resize = new ResizeObserver(measure);
    resize.observe(mount);
    const mutations = new MutationObserver(measure);
    mutations.observe(document.body, { childList: true, subtree: true });
    emit({ type: "ready" });
    return () => {
      cancelAnimationFrame(measureFrame);
      resize.disconnect();
      mutations.disconnect();
      window.removeEventListener("message", receive);
      delete window.brigadierA2ui;
    };
  }, []);

  if (!surface) return null;
  return (
    <CopilotKitProvider
      key={`${surface.surfaceId}:${revision}`}
      agents__unsafe_dev_only={agents}
      generativeUI={configuration}
      enableInspector={false}
      showDevConsole={false}
    >
      <RenderSurface {...surface} edits={edits.current} />
    </CopilotKitProvider>
  );
}

createRoot(mount, { onUncaughtError: () => emit({ type: "error" }) }).render(<App />);
