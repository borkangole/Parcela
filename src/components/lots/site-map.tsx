"use client";

// Read-only map of a subdivision: the real lot shapes from the surveyor's plan,
// coloured by status (sold = cherry, as in the logo). Point at a lot for its details.
import { useState } from "react";
import type { MapShape, ProjectPlan } from "@/data/plan-types";
import { shortLotCode } from "@/data/projects";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { type LotStatus, STATUS_LABEL, StatusLegend, StatusSwatch } from "./lot-status";

export type Lot = { code: string; status: LotStatus; area: number; block: string | null; notes: string | null };

const PAD = 4; // metres of margin around the plan
const FILL: Record<LotStatus, string> = {
  AVAILABLE: "fill-white",
  RESERVED: "fill-ink",
  SOLD: "fill-cherry",
  UNAVAILABLE: "fill-[url(#map-hatch)]",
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
}: { plan: ProjectPlan; lots: Lot[]; size?: "compact" | "large" } & MapSelection) {
  const { lots: LOT_SHAPES, others: OTHER_SHAPES, size: MAP_SIZE } = plan.map;
  const byCode = new Map(lots.map((l) => [l.code, l]));
  const selectedShape = selected ? LOT_SHAPES.find((s) => s.code === selected) : undefined;
  const [hover, setHover] = useState<Lot | null>(null);
  const vb = `${-PAD} ${-PAD} ${MAP_SIZE.width + PAD * 2} ${MAP_SIZE.height + PAD * 2}`;

  return (
    <div>
      {/* Phones: the map keeps a readable size and scrolls sideways. */}
      <div className="-mx-6 overflow-x-auto px-6 pb-1 sm:mx-0 sm:px-0">
        <svg
          viewBox={vb}
          className={cn("w-full min-w-[40rem] sm:min-w-0", size === "large" && "max-h-[36rem]")}
          role="img"
          aria-label={`Map of ${lots.length} lots in ${plan.name}, coloured by status`}
          onMouseLeave={() => setHover(null)}
        >
          <defs>
            <pattern id="map-hatch" width="1.6" height="1.6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="1.6" height="1.6" fill="#f3f3f3" />
              <line x1="0" y1="0" x2="0" y2="1.6" stroke="#d9d9d9" strokeWidth="0.6" />
            </pattern>
            <pattern id="map-easement" width="2.4" height="2.4" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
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
                  s.kind === "EASEMENT" && "fill-[url(#map-easement)]",
                  s.kind === "EXCLUDED" && "fill-[#fbfbfb]",
                )}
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
                />
                <text
                  x={s.label[0]}
                  y={s.label[1]}
                  textAnchor="middle"
                  dominantBaseline="central"
                  className={cn("pointer-events-none font-mono text-[2.3px] font-medium", LABEL[status])}
                >
                  {shortLotCode(s.code)}
                </text>
              </g>
            );
          })}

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

          <NorthArrow x={MAP_SIZE.width - 6} y={MAP_SIZE.height - 22} />
          <ScaleBar x={2} y={MAP_SIZE.height - 4} />
        </svg>
      </div>

      <LotReadout lot={hover} />
    </div>
  );
}

/** The line under a map: the lot you're pointing at, or the colour key. */
export function LotReadout({ lot }: { lot: Lot | null }) {
  return (
    <div className="mt-4 flex min-h-5 items-center gap-2.5 text-[0.8125rem]" aria-live="polite">
      {lot ? (
        <>
          <StatusSwatch status={lot.status} />
          <span className="font-medium text-ink tabular-nums">Lot {lot.code}</span>
          <span className="truncate text-grey">
            Block {lot.block} · {formatNumber(lot.area)} sq.m. · {STATUS_LABEL[lot.status]}
            {lot.notes ? ` · ${lot.notes}` : ""}
          </span>
        </>
      ) : (
        <StatusLegend />
      )}
    </div>
  );
}

function NorthArrow({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`} className="pointer-events-none" aria-hidden>
      <path d="M0 -7 L2.6 2 L0 0.6 L-2.6 2 Z" className="fill-ink" />
      <text y={-8.6} textAnchor="middle" className="fill-ink font-mono text-[3px] font-semibold">
        N
      </text>
    </g>
  );
}

function ScaleBar({ x, y }: { x: number; y: number }) {
  // 0 – 10 – 20 m, alternating black and white like a survey scale
  return (
    <g transform={`translate(${x} ${y})`} className="pointer-events-none" aria-hidden>
      <rect x={0} y={-1.2} width={10} height={1.2} className="fill-ink" />
      <rect x={10} y={-1.2} width={10} height={1.2} className="fill-white stroke-ink" strokeWidth={0.2} />
      {[0, 10, 20].map((m) => (
        <text key={m} x={m} y={-2.4} textAnchor="middle" className="fill-grey font-mono text-[2.2px]">
          {m === 20 ? "20 m" : m}
        </text>
      ))}
    </g>
  );
}
