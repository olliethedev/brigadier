import type { ReactNode } from "react";
import type { CalloutTone } from "../../../shared/a2ui/surface";
import { Check, Info, Warning } from "../icons";
import { cx } from "./cx";

const tones = {
  info: { Icon: Info, accent: "text-link", fill: "bg-fill-subtle" },
  success: { Icon: Check, accent: "text-success", fill: "bg-success-wash" },
  warning: { Icon: Warning, accent: "text-warning", fill: "bg-warning-wash" },
  error: { Icon: Warning, accent: "text-destructive", fill: "bg-destructive-wash" },
};

export function Callout({ title, message, tone, alert, children }: {
  title: string; message: string; tone: CalloutTone; alert?: boolean; children?: ReactNode;
}) {
  const { Icon, accent, fill } = tones[tone];
  return (
    <div role={alert ? "alert" : undefined} className={cx("flex min-w-0 items-start gap-3 rounded-image border border-divider p-3", fill)}>
      <Icon aria-hidden className={cx("mt-0.5 size-icon-md shrink-0", accent)} />
      <div className="flex min-w-0 flex-col gap-1.5 text-sm">
        {title && <p className="font-medium wrap-anywhere">{title}</p>}
        {message && <p className="whitespace-pre-wrap wrap-anywhere text-muted-foreground">{message}</p>}
        {children}
      </div>
    </div>
  );
}
