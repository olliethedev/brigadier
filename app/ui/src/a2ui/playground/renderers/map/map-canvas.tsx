import { useEffect, useRef, useState } from "react";
import type { PointerEvent } from "react";
import { MapPin } from "lucide-react";
import type { z } from "zod";
import type { mapSchema } from "@copilotkit/shared/generative-ui";
import { boundsOf, isLngLat } from "./geo";
import type { LngLat, MapPoint } from "./geo";
import land from "./land.json";

type MapCanvasProps = {
  points?: MapPoint[];
  route?: LngLat[];
  center?: LngLat;
  active?: number | null;
  onActivate?: (i: number | null) => void;
  followActive?: boolean;
  focus?: number | null;
  interactive?: boolean;
  zoom?: number;
  padding?: number;
  plainPins?: boolean;
  basemap?: "dark" | "streets" | "liberty";
};

type View = { center: LngLat; span: number };
const noPoints: MapPoint[] = [];
const noRoute: LngLat[] = [];

export default function MapCanvas({
  points = noPoints, route = noRoute, center, active, onActivate, followActive,
  focus, interactive = true, zoom, padding = 44, plainPins, basemap,
}: MapCanvasProps) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 360, height: 240 });
  const [view, setView] = useState<View>();
  const drag = useRef<{ at: LngLat; view: View } | null>(null);
  const fit = boundsOf([...route, ...points.map((point): LngLat => [point.lon, point.lat])]);
  const ratio = size.width / size.height;
  const dx = fit ? fit[1][0] - fit[0][0] : 0;
  const dy = fit ? fit[1][1] - fit[0][1] : 0;
  const defaultCenter: LngLat = center ?? (fit
    ? [(fit[0][0] + fit[1][0]) / 2, (fit[0][1] + fit[1][1]) / 2] : [0, 0]);
  const paddedWidth = Math.max(size.width / 2, size.width - 2 * padding);
  const defaultSpan = Math.min(400, Math.max(
    360 / 2 ** Math.min(zoom ?? (fit ? 12 : 0), 16),
    Math.max(dx, dy * ratio) * size.width / paddedWidth,
  ));
  const pin = followActive ? points[focus ?? active ?? -1] : undefined;
  const display = view ?? {
    center: pin ? [pin.lon, pin.lat] : defaultCenter,
    span: focus != null && pin ? Math.min(defaultSpan, 0.1) : defaultSpan,
  };
  const { span } = display;
  const [lon, lat] = display.center;
  const vertical = span / ratio;
  const place = ([x, y]: LngLat) => ({
    left: `${100 * (0.5 + (x - lon) / span)}%`,
    top: `${100 * (0.5 - (y - lat) / vertical)}%`,
  });

  useEffect(() => {
    const element = box.current!;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width && entry.contentRect.height) {
        setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => setView(undefined), [
    defaultCenter[0], defaultCenter[1], zoom, focus, active && followActive, dx, dy,
  ]);

  function start(event: PointerEvent<HTMLDivElement>) {
    if (!interactive || event.button !== 0) return;
    drag.current = { at: [event.clientX, event.clientY], view: display };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    const { view: initial, at } = drag.current;
    const scale = initial.span / size.width;
    const x = initial.center[0] - (event.clientX - at[0]) * scale;
    const y = initial.center[1] + (event.clientY - at[1]) * scale;
    setView({ span: initial.span, center: [Math.max(-180, Math.min(180, x)), Math.max(-90, Math.min(90, y))] });
  }

  function scaleBy(factor: number) {
    setView({ center: display.center, span: Math.min(400, Math.max(0.002, span * factor)) });
  }

  return (
    <div ref={box} className="relative h-full w-full overflow-hidden bg-muted" data-basemap={basemap}>
      <div
        className="absolute inset-0 touch-pan-y bg-sky-100 dark:bg-slate-800 data-[dark]:bg-slate-800"
        data-dark={basemap === "dark" || undefined}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
      >
        <svg aria-hidden="true" className="block size-full" viewBox={`${lon - span / 2} ${-lat - vertical / 2} ${span} ${vertical}`}>
          <path d={land} fillRule="evenodd" className="fill-[#ece8de] dark:fill-slate-700 data-[dark]:fill-slate-700" data-dark={basemap === "dark" || undefined} />
          {route.length >= 2 && <polyline
            points={route.map(([x, y]) => `${x},${-y}`).join(" ")}
            fill="none" strokeWidth={4} strokeLinejoin="round" strokeLinecap="round"
            vectorEffect="non-scaling-stroke" className="stroke-blue-600 dark:stroke-blue-400"
          />}
        </svg>
      </div>
      {route.length >= 2 && [route[0], route[route.length - 1]].map((point, i) => (
        <span key={i} aria-hidden="true"
          className={`absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white ${i ? "bg-blue-600" : "bg-emerald-500"}`}
          style={place(point)} />
      ))}
      {points.map((point, i) => {
        const position = place([point.lon, point.lat]);
        const outside = [position.left, position.top].some((n) => parseFloat(n) <= 0 || parseFloat(n) >= 100);
        if (outside) return null;
        return (
          <button
            key={`${point.id ?? point.name}-${i}`}
            type="button"
            title={point.description || point.name}
            aria-label={point.name || `Location ${i + 1}`}
            aria-pressed={active === i}
            className="absolute flex size-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-blue-600 font-semibold text-white shadow-md aria-pressed:bg-slate-900"
            style={position}
            onClick={() => onActivate?.(active === i ? null : i)}
          >
            {plainPins ? <MapPin className="size-4" /> : i + 1}
          </button>
        );
      })}
      {interactive && <div className="absolute right-2 top-2 flex flex-col rounded-md border border-[var(--border)] bg-popover text-sm shadow-md">
        <button type="button" className="size-8" aria-label="Zoom in" onClick={() => scaleBy(0.5)}>+</button>
        <button type="button" className="size-8" aria-label="Zoom out" onClick={() => scaleBy(2)}>−</button>
        <button type="button" className="size-8" aria-label="Fit map" onClick={() => setView(undefined)}>↺</button>
      </div>}
      {active != null && points[active] && <p className="pointer-events-none absolute bottom-2 left-2 max-w-[75%] rounded-md bg-popover px-2 py-1 text-xs shadow-md">
        {points[active].name}{points[active].description && <span className="block text-muted-foreground">{points[active].description}</span>}
      </p>}
      <span className="absolute bottom-0.5 right-2 text-[10px] text-muted-foreground">Natural Earth</span>
    </div>
  );
}

export function OfflineMap(props: z.output<typeof mapSchema> & { setSelected?: (value: string) => void }) {
  const points = (props.markers ?? []).filter((point) => isLngLat(point.lng, point.lat))
    .map((point) => ({ name: point.label, lat: point.lat, lon: point.lng, category: point.category }));
  const active = points.findIndex((point) => point.name === props.selected);
  const center: LngLat | undefined = props.center ? [props.center.lng, props.center.lat] : undefined;

  return <div className="a2-card grid min-w-0 gap-1 overflow-hidden">
    <div style={{ height: Math.max(100, Math.min(640, props.height ?? 240)) }}>
      <MapCanvas points={points} center={center} active={active} zoom={props.zoom}
        route={props.route ? points.map(({ lon, lat }) => [lon, lat]) : undefined}
        onActivate={(index) => props.setSelected?.(index == null ? "" : points[index].name)} />
    </div>
    {points.length > 0 && <div className="flex flex-wrap gap-1 p-2">
      {points.map((point, index) => (
        <button key={index} type="button" aria-pressed={active === index}
          className="rounded-md border border-[var(--border)] px-2 py-1 text-xs aria-pressed:bg-accent"
          onClick={() => props.setSelected?.(point.name)}>{point.name}</button>
      ))}
    </div>}
  </div>;
}
