import DOMPurify from "dompurify";
import { useEffect, useRef, useState } from "react";

import { copyWords, ENLARGE, languageName, sourceWords, undrawnWords } from "../../../shared/code";
import { fixedColors } from "../../../shared/markdown";
import { CopyButton } from "../components/copy-button";
import { cx } from "../components/cx";
import { ErrorLine } from "../components/error-line";
import { TooltipIconButton } from "../components/icon-button";
import { viewImage } from "../components/image-viewer";
import { Code, Expand, Nodes } from "../icons";
import { LOOKS } from "./code";
import { useKept } from "./kept";

type Drawn = { svg: string } | { error: string };
// Drawn once per block and source: a row scrolled back into view, or a thread opened again, shows its diagram at once.
// shortcut: never cleared, as kept.ts; bound it if threads ever hold thousands of diagrams.
const drawn = new Map<string, Drawn>();
// Each block's own SVG ids, so one diagram's accTitle never labels another's.
const idOf = (keep: string) => `pele-${keep.replace(/[^\w-]/g, "-")}`;
// The one enlarged diagram's image: freed when another is enlarged, as the viewer shows one at a time.
let enlarged: string | undefined;

// The SVG pele writes, with no links, images, foreign HTML or style sheets, as a diagram is the model's text [D53].
const clean = (svg: string) =>
  DOMPurify.sanitize(svg, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ["a", "image", "foreignObject", "style"],
    FORBID_ATTR: ["href", "xlink:href", "src"],
  });

async function draw(code: string, keep: string, font: string): Promise<Drawn> {
  try {
    const { renderAsync } = await import("pele/lazy");
    return { svg: clean((await renderAsync(code, { links: false, images: false, fontFamily: font, idPrefix: idOf(keep) })).svg) };
  } catch (error) {
    return { error: undrawnWords(error instanceof Error ? error.message : String(error)) };
  }
}

/**
 * A finished Mermaid fence drawn as its diagram, on the code card, with its code a click away, copy and enlarge; one
 * that can't be drawn says why over its code [D53].
 */
export function Diagram({ code, keep }: { code: string; keep: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useKept(`${keep}:source`);
  const at = `${keep}\n${code}`;
  const [done, setDone] = useState(() => drawn.get(at));
  useEffect(() => {
    if (drawn.has(at)) return setDone(drawn.get(at));
    let live = true;
    void draw(code, keep, getComputedStyle(box.current!).getPropertyValue("--pele-font")).then((result) => {
      drawn.set(at, result);
      if (live) setDone(result);
    });
    return () => void (live = false);
  }, [at]);
  const svg = done && "svg" in done ? done.svg : null;
  const error = done && "error" in done ? done.error : null;
  const source = shown || !!error;
  // The viewer's image has no page CSS around it, so its colours go in fixed.
  const enlarge = () => {
    if (!svg) return;
    // As XML, with its namespace, which an image needs and the sanitizer's HTML drops.
    const root = box.current!.querySelector(".pele")!;
    const drawing = getComputedStyle(root);
    const fixed = fixedColors(new XMLSerializer().serializeToString(root), (name) => drawing.getPropertyValue(name).trim() || undefined);
    if (enlarged) URL.revokeObjectURL(enlarged);
    enlarged = URL.createObjectURL(new Blob([fixed], { type: "image/svg+xml" }));
    viewImage([{ name: `${languageName("mermaid")}.svg`, url: enlarged }], 0);
  };
  const frame = LOOKS.code;
  return (
    <div ref={box} data-look="code" className={cx("diagram relative overflow-clip", frame.border, frame.card)}>
      <div className={cx("flex items-center", frame.head)}>
        <Nodes className="size-icon-sm" />
        <span className="font-medium">{languageName("mermaid")}</span>
        {!error && (
          <TooltipIconButton
            tooltip={sourceWords(shown)}
            pressed={shown}
            size={frame.button}
            className="ms-auto aria-pressed:bg-fill-subtle aria-pressed:text-foreground"
            onClick={() => setShown(!shown)}
          >
            <Code />
          </TooltipIconButton>
        )}
        {svg && !shown && (
          <TooltipIconButton tooltip={ENLARGE} size={frame.button} onClick={enlarge}>
            <Expand />
          </TooltipIconButton>
        )}
        <CopyButton text={code} tooltip={copyWords(false)} copiedTooltip={copyWords(true)} size={frame.button} className={error ? "ms-auto" : undefined} />
      </div>
      <ErrorLine error={error} className="px-5 pb-2" />
      {source ? (
        <pre className={cx("overflow-x-auto font-mono", frame.pre)}>
          <code>{code}</code>
        </pre>
      ) : (
        <div
          className="flex min-h-12 cursor-zoom-in justify-center overflow-x-auto px-5 pb-4"
          onClick={enlarge}
          dangerouslySetInnerHTML={svg ? { __html: svg } : undefined}
        />
      )}
    </div>
  );
}
