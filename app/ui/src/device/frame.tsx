import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

import { cx } from "../components/cx";

/**
 * A device's screen as `sim_shape` reads it from data (D69, D70): w, h and radii (top left, top right, bottom
 * right, bottom left) in the screen's own units, `unit` of them to a point. iOS: Xcode's device type, with its
 * framebuffer mask, the exact outline and any notch. Android: the running device's cut-out path, in its own
 * path language (`@left`, `@dp`, `@bottom`).
 */
export type Shape = { kind: "phone" | "tablet"; w: number; h: number; unit: number; radii: number[]; home: boolean; island: boolean; mask?: string; cutout?: string };

/** Until a device's shape is read: a phone of today's proportions, with nothing cut out. */
export const PLAIN: Shape = { kind: "phone", w: 402, h: 874, unit: 1, radii: [55, 55, 55, 55], home: false, island: false };

// shortcut: the bezels, buttons and island are a family table in points, as no data holds them; upgrade if a
// device type's data ever does. Measured off the devices: an iPhone SE's chins and home button, an iPad's.
function bodyOf(shape: Shape) {
  const u = shape.unit;
  if (shape.home) {
    const [side, chin, radius] = shape.kind === "tablet" ? [48, 112, 60] : [28, 110, 64];
    return { side: side * u, top: chin * u, bottom: chin * u, radii: [1, 2, 3, 4].map(() => radius * u) };
  }
  const bezel = (shape.kind === "tablet" ? 30 : 12) * u;
  return { side: bezel, top: bezel, bottom: bezel, radii: shape.radii.map((r) => r + bezel) };
}

/** Side buttons, as shares of the body's height down its left or right edge (D70: drawn, not pressable). */
function buttonsOf(shape: Shape, ios: boolean): { right: boolean; at: number; len: number }[] {
  if (shape.kind === "tablet") return [{ right: true, at: 0.1, len: 0.05 }, { right: true, at: 0.17, len: 0.05 }];
  if (!ios) return [{ right: true, at: 0.22, len: 0.07 }, { right: true, at: 0.33, len: 0.12 }];
  return [
    { right: false, at: 0.17, len: 0.035 },
    { right: false, at: 0.245, len: 0.065 },
    { right: false, at: 0.325, len: 0.065 },
    { right: true, at: 0.27, len: 0.1 },
  ];
}

/**
 * The device as hardware around its screen: an even black bezel and rim (an SE's or older iPad's chins and home
 * button), the screen clipped to its own outline, the cut-out where the device has one. The island shows only
 * with no picture, as iOS draws it in its frames. Landscape turns the hardware a quarter left; `children` fill
 * the screen the right way up. `width` is the screen's, at a zoom.
 */
export function DeviceFrame({ shape, ios, landscape, live, width, className, children }: { shape: Shape; ios: boolean; landscape?: boolean; live?: boolean; width?: number; className?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [across, setAcross] = useState(0);
  useLayoutEffect(() => {
    const node = box.current;
    if (!node) return;
    const seen = new ResizeObserver(() => setAcross(node.clientWidth));
    seen.observe(node);
    return () => seen.disconnect();
  }, []);
  const body = bodyOf(shape);
  const [bw, bh] = [shape.w + 2 * body.side, shape.h + body.top + body.bottom];
  // Pixels to a screen unit, from the box's width as laid out.
  const k = across / (landscape ? bh : bw);
  const px = (n: number) => n * k;
  const thick = Math.max(2, px(4 * shape.unit));
  const screen = { left: px(body.side), top: px(body.top), width: px(shape.w), height: px(shape.h) };
  return (
    <div
      ref={box}
      className={cx("relative shrink-0", className)}
      style={{ aspectRatio: landscape ? `${bh} / ${bw}` : `${bw} / ${bh}`, width: width ? (width * (landscape ? bh : bw)) / (landscape ? shape.h : shape.w) : undefined }}
    >
      {k > 0 && (
        <div
          className="absolute top-1/2 left-1/2"
          style={{ width: px(bw), height: px(bh), transform: `translate(-50%, -50%)${landscape ? " rotate(-90deg)" : ""}` }}
        >
          {buttonsOf(shape, ios).map((each, i) => (
            <span
              key={i}
              aria-hidden
              className="absolute rounded-full bg-[#6b6b70]"
              style={{ top: each.at * px(bh), height: each.len * px(bh), width: thick, [each.right ? "right" : "left"]: -thick + 0.5 }}
            />
          ))}
          <div className="absolute inset-0 bg-[#0b0b0c] shadow-overlay ring-1 ring-[#48484a]" style={{ borderRadius: body.radii.map((r) => `${px(r)}px`).join(" ") }}>
            {shape.home && (
              <>
                {/* An iPhone's earpiece; an iPad's camera. */}
                <span
                  aria-hidden
                  className="absolute left-1/2 -translate-x-1/2 rounded-full bg-[#2c2c2e]"
                  style={shape.kind === "tablet" ? { top: px(body.top / 2 - 5), width: px(10), height: px(10) } : { top: px(body.top / 2 - 3), width: px(60), height: px(6) }}
                />
                <span
                  aria-hidden
                  className="absolute left-1/2 -translate-x-1/2 rounded-full ring-[#3a3a3c]"
                  style={{ top: px(body.top + shape.h + body.bottom / 2) - px(30 * shape.unit), width: px(60 * shape.unit), height: px(60 * shape.unit), boxShadow: `inset 0 0 0 ${Math.max(1, px(3 * shape.unit))}px #3a3a3c` }}
                />
              </>
            )}
            <div
              className="absolute overflow-hidden bg-surface-under"
              style={{
                ...screen,
                borderRadius: shape.radii.map((r) => `${px(r)}px`).join(" "),
                maskImage: shape.mask ? `url(${shape.mask})` : undefined,
                maskSize: "100% 100%",
              }}
            >
              {landscape ? (
                <div className="absolute top-1/2 left-1/2 flex" style={{ width: screen.height, height: screen.width, transform: "translate(-50%, -50%) rotate(90deg)" }}>
                  {children}
                </div>
              ) : (
                <div className="flex size-full">{children}</div>
              )}
              {shape.island && !live && (
                <span aria-hidden className="absolute left-1/2 -translate-x-1/2 rounded-full bg-[#000]" style={{ top: px(11), width: px(126), height: px(37) }} />
              )}
              {shape.cutout && <Cutout spec={shape.cutout} shape={shape} />}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Android's cut-out path (DisplayCutout's spec): SVG path data in pixels, x from the screen's middle unless `@left`
 * or `@right`, in dp after `@dp`; what follows `@bottom` sits on the bottom edge.
 */
function Cutout({ spec, shape }: { spec: string; shape: Shape }) {
  const [top, bottom] = spec.split("@bottom");
  const piece = (text: string | undefined, onBottom: boolean) => {
    const path = text?.replace(/@\w+/g, "").trim();
    if (!path) return null;
    const scale = /@dp/.test(spec) ? shape.unit : 1;
    const x = /@left/.test(text ?? "") ? 0 : /@right/.test(text ?? "") ? shape.w : shape.w / 2;
    return <path d={path} transform={`translate(${x} ${onBottom ? shape.h : 0}) scale(${scale})`} />;
  };
  return (
    <svg aria-hidden className="pointer-events-none absolute inset-0 size-full" viewBox={`0 0 ${shape.w} ${shape.h}`} preserveAspectRatio="none" fill="#000">
      {piece(top, false)}
      {piece(bottom, true)}
    </svg>
  );
}
