// What a spot of a variant's live page is, read by a script in the page that changes nothing: the element under the
// point, its component and file:line where the page's framework names them in a dev build (React, Vue, Svelte), its
// HTML; and a crop of it from the page's picture [D2055, 4.21].
import { agentCapture } from "../browser/hands";
import { agentPage } from "../browser/layer";
import type { Spot } from "../../../shared/mockup";

export type Probe = { spot: (x: number, y: number) => Promise<Spot | null>; crop: (box: Spot["box"]) => Promise<string | null> };

/** The live pages that can be read, by their address: only the sub-tab in front runs live. */
const probes = new Map<string, Probe>();

export const probeOf = (url: string): Probe | undefined => probes.get(url);

/** Page `id`, showing `url`, can be read now; null when it goes. */
export function setProbe(url: string, id: string | null): void {
  if (!id) return void probes.delete(url);
  probes.set(url, {
    spot: (x, y) => (agentPage(id).element?.executeJavaScript(`(${read})(${x}, ${y})`) ?? Promise.resolve(null)).catch(() => null) as Promise<Spot | null>,
    crop: (box) => cropOf(id, box).catch(() => null),
  });
}

/** Runs in the page. shortcut: file:line is the dev build's (React 19's from its element's stack, so Vite's served
 *  file, its line near the source's); a page with a source map plugin of its own would give it exact. */
function read(fx: number, fy: number) {
  const e = document.elementFromPoint(fx * innerWidth, fy * innerWidth) as (Element & Record<string, any>) | null;
  if (!e || e === document.documentElement || e === document.body) return null;
  const short = (file: string) => file.replace(/^[a-z]+:\/\/[^/]*\//, "").replace(/[?#].*$/, "").split(/[\\/]/).slice(-3).join("/");
  const key = Object.keys(e).find((k) => k.startsWith("__reactFiber$"));
  const host = key ? e[key] : null;
  let component: string | null = null;
  for (let f = host; f && !component; f = f.return) {
    const t = f.type;
    component = (t && typeof t !== "string" && (t.displayName || t.name || t.render?.displayName || t.render?.name)) || null;
  }
  let source: string | null = null;
  if (host?._debugSource) source = `${short(host._debugSource.fileName)}:${host._debugSource.lineNumber}`;
  else if (host?._debugStack?.stack) {
    const frames = String(host._debugStack.stack).split("\n").slice(1).filter((l) => !/node_modules|\.vite\/deps|react-dom|jsx-dev-runtime|react-stack/.test(l));
    const at = frames.map((l) => /\(?((?:https?|file):\/\/[^\s()]+?):(\d+):\d+\)?\s*$/.exec(l)).find(Boolean);
    if (at) source = `${short(at[1]!)}:${at[2]}`;
  }
  const vue = e.__vueParentComponent?.type;
  if (!component && vue) component = vue.name || vue.__name || null;
  if (!source && vue?.__file) source = short(vue.__file);
  const svelte = e.__svelte_meta?.loc;
  if (!source && svelte) source = `${short(svelte.file)}:${svelte.line}`;
  const r = e.getBoundingClientRect();
  const whole = e.outerHTML.replace(/\s+/g, " ");
  const html = whole.length > 400 ? `${whole.slice(0, 400)}…` : whole;
  return { tag: e.tagName.toLowerCase(), component, source, html, box: { x: r.left / innerWidth, y: r.top / innerWidth, w: r.width / innerWidth, h: r.height / innerWidth } };
}

/** The element's part of the page's picture, as base64 PNG. */
async function cropOf(id: string, box: Spot["box"]): Promise<string | null> {
  const { png } = await agentCapture(id);
  return cropImage(await createImageBitmap(new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], { type: "image/png" })), box);
}

/** A pin on a gallery picture, which has no live element: the picture's part around its point, as base64 PNG. */
export async function cropAround(picture: string, at: { x: number; y: number }): Promise<string | null> {
  // An image, not fetch: the app's own attachment URLs load in an <img> but refuse fetch.
  const element = new Image();
  element.src = picture;
  const image = await element.decode().then(() => createImageBitmap(element)).catch(() => null);
  return image && cropImage(image, { x: at.x - 0.15, y: at.y - 0.1, w: 0.3, h: 0.2 }).catch(() => null);
}

/** `box`, in fractions of the image's width, cut from it as base64 PNG. */
async function cropImage(image: ImageBitmap, box: Spot["box"]): Promise<string | null> {
  const x = Math.max(0, Math.round(box.x * image.width));
  const y = Math.max(0, Math.round(box.y * image.width));
  const w = Math.min(image.width - x, Math.round(box.w * image.width));
  const h = Math.min(image.height - y, Math.round(box.h * image.width));
  if (w < 1 || h < 1) return null;
  const canvas = new OffscreenCanvas(w, h);
  canvas.getContext("2d")?.drawImage(image, x, y, w, h, 0, 0, w, h);
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer());
  let text = "";
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}
