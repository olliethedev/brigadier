/** A device view's picture: how it's drawn, and the last one handed between its views in a window. */
import { useCallback, useRef, useState, type RefObject } from "react";

export type Picture = VideoFrame | ImageBitmap;

// A view's last frame, handed to its device's next view in this window, so a move to another place shows it at once, not
// Starting up (D107). Taken only within a second, so a view opened later never shows an old frame as live.
// shortcut: one frame per device stays held until its next view, or for good if none comes; fine at a few devices.
export const handed = new Map<string, { picture: Picture; rot: number; turn: number; at: number }>();
export const take = (id: string | undefined) => {
  const was = id === undefined ? undefined : handed.get(id);
  if (!was || id === undefined) return undefined;
  handed.delete(id);
  if (performance.now() - was.at < 1000) return was;
  was.picture.close();
  return undefined;
};
export const sizeOf = (picture: Picture) => (picture instanceof VideoFrame ? { w: picture.displayWidth, h: picture.displayHeight } : { w: picture.width, h: picture.height });

/** Paints a view's picture on its canvas, turned by `turn` quarter turns. */
export function usePainter(shown: RefObject<{ picture?: Picture; rot: number; turn: number }>) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const paint = useCallback(() => {
    const [view, picture] = [canvas.current, shown.current.picture];
    if (!view || !picture) return;
    const [width, height] = picture instanceof VideoFrame ? [picture.displayWidth, picture.displayHeight] : [picture.width, picture.height];
    // A quarter turn left for each of `turn`, about the middle.
    const turn = shown.current.turn;
    const [w, h] = turn % 2 ? [height, width] : [width, height];
    // Drawn at the size it shows, never above the frame's: a PiP copies and composites a tenth of the pixels (D119).
    const k = Math.min(1, (view.clientWidth * devicePixelRatio) / w || 1, (view.clientHeight * devicePixelRatio) / h || 1);
    const [cw, ch] = [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
    if (view.width !== cw || view.height !== ch) [view.width, view.height] = [cw, ch];
    const g = view.getContext("2d");
    if (!g) return;
    g.setTransform(k, 0, 0, k, cw / 2, ch / 2);
    g.rotate((-turn * Math.PI) / 2);
    g.drawImage(picture, -width / 2, -height / 2);
    g.setTransform(1, 0, 0, 1, 0, 0);
  }, []);
  // At most one draw per screen refresh, of the newest frame, as ws-scrcpy does.
  const drawing = useRef(0);
  const draw = useCallback(() => {
    drawing.current ||= requestAnimationFrame(() => ((drawing.current = 0), paint()));
  }, [paint]);
  // The longest side it shows, in device pixels, which the stream is sent at (D127): rounded up and settled, so a
  // drag doesn't resize the stream at every step. The first is at once, so a view starting asks its size.
  const [side, setSide] = useState<number>();
  const settle = useRef(0);
  const measure = useCallback((view: HTMLCanvasElement) => {
    const next = Math.ceil((Math.max(view.clientWidth, view.clientHeight) * devicePixelRatio) / 160) * 160;
    if (!next) return;
    setSide((was) => was ?? next);
    clearTimeout(settle.current);
    settle.current = window.setTimeout(() => setSide(next), 300);
  }, []);
  // A resize draws the last frame again at the new size, as a still screen sends none.
  const canvasRef = useCallback(
    (view: HTMLCanvasElement | null) => {
      canvas.current = view;
      if (!view) return;
      paint();
      const heard = new ResizeObserver(() => (paint(), measure(view)));
      heard.observe(view);
      return () => ((canvas.current = null), heard.disconnect(), clearTimeout(settle.current));
    },
    [paint, measure],
  );
  return { canvas, paint, draw, canvasRef, side };
}
