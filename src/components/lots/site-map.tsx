"use client";

// Map of a subdivision: the real lot shapes from the surveyor's plan, coloured by status
// (sold = cherry, as in the logo). Point at a lot for its details. Zoom with the buttons,
// or click the map and use the mouse wheel; drag to move around when zoomed in.
import { Minus, Plus, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { MapShape, Placement, ProjectPlan } from "@/data/plan-types";
import { lotCategory, planCategories, shortLotCode } from "@/data/projects";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CATEGORY_COLOR, CATEGORY_NAME, type LotStatus, STATUS_LABEL, StatusLegend, StatusSwatch } from "./lot-status";

export type Lot = { code: string; status: LotStatus; area: number; block: string | null; notes: string | null };
/** One subdivision for the satellite map: where it sits and its lots' statuses. */
export type MapSite = { slug: string; name: string; placement: Placement; lots: Lot[] };

const PAD = 2; // metres of margin around the plan
const MAX_ZOOM = 8;
const FILL: Record<LotStatus, string> = {
  AVAILABLE: "fill-white",
  RESERVED: "fill-ink",
  SOLD: "fill-cherry",
  UNAVAILABLE: "", // the hatch, set per map below
};
const LABEL: Record<LotStatus, string> = {
  AVAILABLE: "fill-ink/70",
  RESERVED: "fill-white",
  SOLD: "fill-white",
  UNAVAILABLE: "fill-grey",
};
const OTHER_NAME: Record<NonNullable<MapShape["kind"]>, string> = {
  ROAD: "Road",
  EASEMENT: "Easement",
  EXCLUDED: "Excluded area",
};

/** The map's height, shared by the plan and satellite views. */
export const MAP_HEIGHT = { compact: "h-[20rem]", large: "h-[26rem] sm:h-[34rem]" } as const;

/** A name written on the map, for a drawing of several sites. */
export type MapCaption = { at: [number, number]; align: "start" | "end"; title: string; meta?: string };

export type MapSelection = {
  /** The lot that's open, drawn with a heavy outline. */
  selected?: string | null;
  /** Called with a lot's code when it's clicked. Without it the map is read-only. */
  onSelect?: (code: string) => void;
  /** Lots hidden by a filter: drawn faintly. */
  dimmed?: ReadonlySet<string>;
};

export function SiteMap({
  plan,
  lots,
  selected,
  onSelect,
  dimmed,
  size = "compact",
  captions,
}: { plan: ProjectPlan; lots: Lot[]; size?: "compact" | "large"; captions?: MapCaption[] } & MapSelection) {
  const { lots: LOT_SHAPES, others: OTHER_SHAPES, size: MAP_SIZE } = plan.map;
  const byCode = new Map(lots.map((l) => [l.code, l]));
  // Corner and prime lots: outlined in their colour, on top of every lot, so the status fill stays.
  const kinds = useMemo(() => planCategories(plan), [plan]);
  const selectedShape = selected ? LOT_SHAPES.find((s) => s.code === selected) : undefined;
  const [hover, setHover] = useState<Lot | null>(null);
  // Each map names its own patterns. Two maps can be on a page at once (the Lots tab stays
  // in the page, hidden, while an inquiry's map is open), and a shared name would make the
  // visible map borrow the hidden one's hatch, which draws nothing.
  const uid = useId().replace(/[^\w-]/g, "");
  const hatch = `map-hatch-${uid}`;
  const easement = `map-easement-${uid}`;

  // What part of the plan is on screen, in plan metres. The whole plan to start with.
  const full = { x: -PAD, y: -PAD, w: MAP_SIZE.width + PAD * 2, h: MAP_SIZE.height + PAD * 2 };
  const [view, setView] = useState(full);
  const zoom = full.w / view.w;
  const svgRef = useRef<SVGSVGElement>(null);

  // Keep the view inside the plan, between "all of it" and MAX_ZOOM.
  const clamp = useCallback(
    (v: { x: number; y: number; w: number; h: number }) => {
      const w = Math.min(full.w, Math.max(full.w / MAX_ZOOM, v.w));
      const h = (w * full.h) / full.w;
      const x = Math.min(full.x + full.w - w, Math.max(full.x, v.x));
      const y = Math.min(full.y + full.h - h, Math.max(full.y, v.y));
      return { x, y, w, h };
    },
    [full.x, full.y, full.w, full.h],
  );

  /** A point on screen, in plan metres. */
  const toPlan = useCallback((clientX: number, clientY: number) => {
    const svg = svgRef.current;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return null;
    const p = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    return { x: p.x, y: p.y };
  }, []);

  /** Zoom by `factor` keeping the point `at` (plan metres) where it is on screen. */
  const zoomBy = useCallback(
    (factor: number, at?: { x: number; y: number }) => {
      setView((v) => {
        const c = at ?? { x: v.x + v.w / 2, y: v.y + v.h / 2 };
        const w = v.w / factor;
        const h = v.h / factor;
        return clamp({ x: c.x - ((c.x - v.x) * w) / v.w, y: c.y - ((c.y - v.y) * h) / v.h, w, h });
      });
    },
    [clamp],
  );

  // Mouse wheel zooms once the map has been clicked (so scrolling the page still works).
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      if (document.activeElement !== svg && !e.ctrlKey) return;
      e.preventDefault();
      zoomBy(Math.exp(-e.deltaY * 0.0015), toPlan(e.clientX, e.clientY) ?? undefined);
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [zoomBy, toPlan]);

  // Drag to move around when zoomed in. A drag isn't a click, so it doesn't open a lot.
  const drag = useRef<{ x: number; y: number; view: typeof view; moved: boolean } | null>(null);
  const dragged = useRef(false);
  function onPointerDown(e: React.PointerEvent<SVGSVGElement>) {
    dragged.current = false;
    if (zoom <= 1.001 || e.button !== 0) return;
    drag.current = { x: e.clientX, y: e.clientY, view, moved: false };
  }
  function onPointerMove(e: React.PointerEvent<SVGSVGElement>) {
    const d = drag.current;
    const ctm = svgRef.current?.getScreenCTM();
    if (!d || !ctm) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    if (!d.moved) {
      d.moved = true;
      svgRef.current?.setPointerCapture(e.pointerId);
    }
    dragged.current = true;
    setView(clamp({ ...d.view, x: d.view.x - dx / ctm.a, y: d.view.y - dy / ctm.d }));
  }
  function onPointerUp() {
    drag.current = null;
  }

  // Pixels per metre on screen, for the scale bar; and the box's size to work it out.
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(svg);
    return () => ro.disconnect();
  }, []);
  const pxPerM = box.w && box.h ? Math.min(box.w / view.w, box.h / view.h) : 0;

  return (
    <div>
      <div className="relative">
        <svg
          ref={svgRef}
          viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
          // A fixed height, the same as the satellite view: every plan is scaled to fit inside it
          // (whatever its shape), so the panel never changes size between projects or views.
          className={cn(
            "block w-full rounded-md outline-none select-none focus-visible:ring-2 focus-visible:ring-ring",
            MAP_HEIGHT[size],
            zoom > 1.001 && "cursor-grab active:cursor-grabbing",
          )}
          // Touch: let the page scroll until you've zoomed in; then a drag moves the map.
          style={{ touchAction: zoom > 1.001 ? "none" : "pan-x pan-y" }}
          tabIndex={0}
          role="img"
          aria-label={`Map of ${lots.length} lots in ${plan.name}, coloured by status. Plus and minus keys zoom.`}
          onMouseLeave={() => setHover(null)}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onClickCapture={(e) => {
            if (dragged.current) {
              e.stopPropagation();
              dragged.current = false;
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "+" || e.key === "=") zoomBy(1.5);
            else if (e.key === "-" || e.key === "_") zoomBy(1 / 1.5);
            else if (e.key === "0") setView(full);
            else return;
            e.preventDefault();
          }}
        >
          <defs>
            <pattern id={hatch} width="1.6" height="1.6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="1.6" height="1.6" fill="#d4d4d4" />
              <line x1="0" y1="0" x2="0" y2="1.6" stroke="#b3b3b3" strokeWidth="0.6" />
            </pattern>
            <pattern id={easement} width="2.4" height="2.4" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
              <rect width="2.4" height="2.4" fill="#fafafa" />
              <line x1="0" y1="0" x2="0" y2="2.4" stroke="#e6e6e6" strokeWidth="0.5" />
            </pattern>
          </defs>

          {/* Roads, easement and excluded land */}
          {OTHER_SHAPES.map((s) => (
            <g key={s.code}>
              <path
                d={s.path}
                vectorEffect="non-scaling-stroke"
                strokeWidth={1}
                className={cn(
                  "stroke-silver",
                  s.kind === "ROAD" && "fill-[#f1f1f1]",
                  s.kind === "EXCLUDED" && "fill-[#fbfbfb]",
                )}
                style={s.kind === "EASEMENT" ? { fill: `url(#${easement})` } : undefined}
                strokeDasharray={s.kind === "EXCLUDED" ? "6 3 1 3" : undefined}
              />
              {/* Named areas and excluded land get a label; roads are clear enough as they are. */}
              {(s.name || s.kind === "EXCLUDED") && (
                <text
                  x={s.label[0]}
                  y={s.label[1]}
                  textAnchor="middle"
                  dominantBaseline="central"
                  className="pointer-events-none fill-grey font-mono text-[2.6px] tracking-[0.2em] uppercase"
                >
                  {s.name ?? (s.kind ? OTHER_NAME[s.kind] : "")}
                </text>
              )}
            </g>
          ))}

          {/* Lots */}
          {LOT_SHAPES.map((s) => {
            const lot = byCode.get(s.code);
            const status: LotStatus = lot?.status ?? "UNAVAILABLE";
            const active = hover?.code === s.code;
            return (
              <g
                key={s.code}
                onMouseEnter={() => lot && setHover(lot)}
                onClick={onSelect && lot ? () => onSelect(s.code) : undefined}
                className={cn(onSelect && "cursor-pointer", dimmed?.has(s.code) && "opacity-25", "transition-opacity duration-200")}
              >
                <path
                  d={s.path}
                  vectorEffect="non-scaling-stroke"
                  strokeWidth={active ? 2.5 : 1}
                  strokeLinejoin="round"
                  className={cn(FILL[status], active ? "stroke-ink" : "stroke-ink/35", "transition-[stroke-width] duration-150")}
                  style={status === "UNAVAILABLE" ? { fill: `url(#${hatch})` } : undefined}
                />
                <text
                  x={s.label[0]}
                  y={s.label[1]}
                  textAnchor="middle"
                  dominantBaseline="central"
                  data-lot-label
                  className={cn("pointer-events-none font-mono text-[2.5px] font-medium", LABEL[status])}
                >
                  {shortLotCode(s.code)}
                </text>
              </g>
            );
          })}

          {/* Corner and prime outlines, over the lots (not on the one being pointed at, which keeps its dark outline) */}
          {LOT_SHAPES.map((s) => {
            const kind = kinds.get(s.code);
            if (!kind || hover?.code === s.code) return null;
            return (
              <path
                key={`kind-${s.code}`}
                d={s.path}
                vectorEffect="non-scaling-stroke"
                strokeWidth={2.25}
                strokeLinejoin="round"
                fill="none"
                stroke={CATEGORY_COLOR[kind]}
                className={cn("pointer-events-none", dimmed?.has(s.code) && "opacity-25")}
              />
            );
          })}

          {/* Site names, in the open ground beside each site */}
          {captions?.map((c) => (
            <g key={c.title} textAnchor={c.align} className="pointer-events-none font-mono uppercase">
              <text x={c.at[0]} y={c.at[1]} className="fill-ink text-[4.4px] font-medium tracking-[0.16em]">
                {c.title}
              </text>
              {c.meta ? (
                <text x={c.at[0]} y={c.at[1] + 7} className="fill-grey text-[3.4px] tracking-[0.12em]">
                  {c.meta}
                </text>
              ) : null}
            </g>
          ))}

          {/* The open lot, outlined on top of its neighbours */}
          {selectedShape ? (
            <path
              d={selectedShape.path}
              vectorEffect="non-scaling-stroke"
              strokeWidth={3}
              strokeLinejoin="round"
              className="pointer-events-none fill-none stroke-ink"
            />
          ) : null}

        </svg>

        {/* Zoom */}
        <div className="absolute top-2 left-2 flex flex-col overflow-hidden rounded-lg border border-border/80 bg-card shadow-sm">
          <MapButton label="Zoom in" onClick={() => zoomBy(1.5)} disabled={zoom >= MAX_ZOOM - 0.01}>
            <Plus />
          </MapButton>
          <MapButton label="Zoom out" onClick={() => zoomBy(1 / 1.5)} disabled={zoom <= 1.001} divider>
            <Minus />
          </MapButton>
          {zoom > 1.001 ? (
            <MapButton label="Show the whole plan" onClick={() => setView(full)} divider>
              <RotateCcw />
            </MapButton>
          ) : null}
        </div>

        <NorthArrow />
        {pxPerM ? <ScaleBar pxPerM={pxPerM} /> : null}
      </div>

      <LotReadout lot={hover} kinds={kinds.size > 0} />
    </div>
  );
}

/** The line under a map: the lot you're pointing at, or the colour key. */
export function LotReadout({ lot, site, kinds }: { lot: Lot | null; site?: string | null; kinds?: boolean }) {
  const kind = lot ? lotCategory(lot.code) : undefined;
  return (
    <div className="mt-4 flex min-h-5 items-center gap-2.5 text-[0.8125rem]" aria-live="polite">
      {lot ? (
        <>
          <StatusSwatch status={lot.status} />
          <span className="font-medium text-ink tabular-nums">Lot {lot.code}</span>
          <span className="truncate text-grey">
            Block {lot.block} · {formatNumber(lot.area)} sq.m. · {kind ? `${CATEGORY_NAME[kind]} lot · ` : ""}
            {STATUS_LABEL[lot.status]}
            {lot.notes ? ` · ${lot.notes}` : ""}
            {site ? ` · ${site}` : ""}
          </span>
        </>
      ) : (
        <StatusLegend kinds={kinds} />
      )}
    </div>
  );
}

function MapButton({
  label,
  onClick,
  disabled,
  divider,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  divider?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex size-8 items-center justify-center text-ink transition-colors outline-none hover:bg-muted focus-visible:bg-muted disabled:text-silver disabled:hover:bg-transparent [&_svg]:size-4",
        "easy:size-11 easy:[&_svg]:size-5",
        divider && "border-t border-border/80",
      )}
    >
      {children}
    </button>
  );
}

function NorthArrow() {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute right-2 bottom-2 flex flex-col items-center gap-0.5 rounded-md bg-card/85 px-1.5 py-1 text-ink"
    >
      <span className="font-mono text-[0.625rem] leading-none font-semibold">N</span>
      <svg viewBox="-3 -7 6 9.5" width="12" height="19">
        <path d="M0 -7 L2.6 2 L0 0.6 L-2.6 2 Z" className="fill-ink" />
      </svg>
    </div>
  );
}

/** A survey-style scale (0 – L/2 – L metres) that stays true as you zoom. */
function ScaleBar({ pxPerM }: { pxPerM: number }) {
  const metres = [5, 10, 20, 50, 100, 200].find((m) => m * pxPerM >= 60) ?? 200;
  const half = (metres * pxPerM) / 2;
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute bottom-2 left-2 rounded-md bg-card/85 px-3 pt-1 pb-1.5 font-mono text-[0.625rem] text-grey"
    >
      <div className="relative mb-1 h-3" style={{ width: half * 2 }}>
        <span className="absolute left-0 -translate-x-1/2">0</span>
        <span className="absolute -translate-x-1/2" style={{ left: half }}>
          {metres / 2}
        </span>
        <span className="absolute right-0 translate-x-1/2 whitespace-nowrap">{metres} m</span>
      </div>
      <div className="flex h-1.5 border border-ink" style={{ width: half * 2 }}>
        <div className="h-full bg-ink" style={{ width: half }} />
      </div>
    </div>
  );
}
