import { type ComponentType } from "react";
import DOMPurify from "dompurify";
import { createGenerativeUI, standardUI } from "@copilotkit/react-core/v2/generative-ui";
import { type z } from "zod";
import { ownEntries } from "./playground/entries";
import type { ComponentName } from "./playground/definitions";
import { chartRenderers } from "./playground/renderers/charts";
import { contentRenderers } from "./playground/renderers/content";
import { dataRenderers } from "./playground/renderers/data";
import { domainRenderers } from "./playground/renderers/domain";
import { feedbackRenderers } from "./playground/renderers/feedback";
import { inputRenderers } from "./playground/renderers/inputs";
import { layoutRenderers } from "./playground/renderers/layout";
import { mapRenderers } from "./playground/renderers/maps";
import { OfflineMap } from "./playground/renderers/map/map-canvas";
import { safeLink } from "./bridge";

export const catalogId = "https://copilotkit.ai/a2ui/catalogs/playground/v1";
type RenderProps = Record<string, unknown>;

const renderers = {
  ...layoutRenderers,
  ...contentRenderers,
  ...dataRenderers,
  ...chartRenderers,
  ...mapRenderers,
  ...inputRenderers,
  ...feedbackRenderers,
  ...domainRenderers,
};

function node(name: ComponentName) {
  const Render = renderers[name] as unknown as ComponentType<{ props: RenderProps }>;
  return function PlaygroundNode({ onAction, ...props }: RenderProps) {
    const action = typeof onAction === "function" ? () => void onAction({}) : undefined;
    return <div className="a2-node" data-a2-type={name}><Render props={{ ...props, action }} /></div>;
  };
}

function HtmlView({ html, title, height, width }: RenderProps) {
  const sanitized = DOMPurify.sanitize(typeof html === "string" ? html : "", {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["form", "iframe", "style", "link", "meta", "base", "video", "audio"],
    FORBID_ATTR: ["href", "src", "srcset", "style", "action", "formaction", "target"],
  });
  return (
    <iframe
      sandbox=""
      srcDoc={sanitized}
      title={typeof title === "string" ? title : "HTML content"}
      className={`a2-card block max-w-full ${typeof width === "number" ? "" : "w-full"}`}
      width={typeof width === "number" ? width : undefined}
      height={typeof height === "number" ? Math.max(64, Math.min(height, 720)) : 360}
    />
  );
}

function Media({ url, title, description, posterUrl, audio }: RenderProps & { audio?: boolean }) {
  const embedded = typeof url === "string" && url.startsWith(audio ? "data:audio/" : "data:video/");
  const href = safeLink(url);
  const label = typeof title === "string" ? title : typeof description === "string" ? description : audio ? "Open audio" : "Open video";
  if (!embedded) return href ? <a href={href} className="a2-card block p-3 underline">{label}</a> : <p>{label}</p>;
  return audio ? <audio aria-label={label} src={url} controls className="w-full" /> : (
    <video aria-label={label} src={url} controls playsInline
      poster={typeof posterUrl === "string" ? posterUrl : undefined} className="w-full" />
  );
}

const standardOverrides = Object.fromEntries(
  [...standardUI.components].map(([name, definition]) => {
    const Render = (name === "HtmlView" ? HtmlView
      : name === "Map" ? OfflineMap
      : name === "Video" ? Media
      : name === "AudioPlayer" ? (props: RenderProps) => <Media {...props} audio />
      : definition.component) as ComponentType<RenderProps>;
    return [name, { component: ({ onVisible: _onVisible, ...props }: RenderProps) => (
      <span className="a2-node" data-a2-type={name}><Render {...props} /></span>
    ) }];
  }),
);

export const catalog = createGenerativeUI({
  id: catalogId,
  extends: [standardUI],
  overrides: standardOverrides as never,
  components: ownEntries(node) as unknown as Record<
    ComponentName,
    { component: ComponentType<never>; props: z.ZodObject<z.ZodRawShape> }
  >,
});
