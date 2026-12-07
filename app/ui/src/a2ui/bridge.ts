import type { A2uiAction } from "../../../shared/a2ui";
import type { A2uiDraft } from "../../../shared/a2ui-draft";

export type Theme = "light" | "dark";

export interface SurfaceUpdate {
  surfaceId: string;
  messages: readonly unknown[];
  theme?: Theme;
  readOnly?: boolean;
  pending?: boolean;
  draft?: A2uiDraft | null;
}

export type SurfaceMessage =
  | { type: "ready" }
  | { type: "height"; height: number }
  | { type: "error" }
  | { type: "link"; url: string }
  | { type: "action"; action: A2uiAction }
  | { type: "draft"; draft: A2uiDraft | null };

export const surfaceUpdateType = "brigadier-a2ui:update";

export function safeLink(value: unknown): string | undefined {
  if (typeof value !== "string" || !/^https:\/\//i.test(value)) return;
  try {
    const url = new URL(value);
    if (!url.username && !url.password) return url.href;
  } catch {
    return;
  }
}
