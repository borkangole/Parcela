"use client";

// The login screen's site map: every subdivision's real lot shapes, from the surveyors' plans,
// drawn together on black at the same scale and both facing north, fitted into one picture.
// (They're 2.4 km apart on the ground; here they sit side by side so both read at a good size.)
// Point at a lot to light it cherry and read its details below.
// Public facts only (lot codes, blocks, areas). No sale status is shown before login.
import { useMemo, useState } from "react";
import type { ProjectPlan } from "@/data/plan-types";
import { PLANS } from "@/data/projects";
import { cn } from "@/lib/utils";

const fmt = new Intl.NumberFormat("en-PH");

// Where each plan sits in the picture (metres), and where its name goes. Worked out so the two
// shapes interlock along their long diagonal edges, at least 14 m apart, filling the frame.
// A new subdivision needs a place here to appear on the login screen.
const LAYOUT: Record<string, { at: [number, number]; caption: [number, number]; align: "start" | "end" }> = {
  "costa-preciosa": { at: [0, 0], caption: [2, 104], align: "start" },
  "san-miguel-3668": { at: [136, 28], caption: [344.5, 8], align: "end" },
};
const FRAME = { x: -4, y: -4, width: 352.5, height: 228.14 };

type Site = { plan: ProjectPlan; n: number; at: [number, number]; caption: [number, number]; align: "start" | "end"; count: number; area: number };
type Hovered = { code: string; block: string; area: number; site: string } | null;

export function SiteShowcase() {
  const [hovered, setHovered] = useState<Hovered>(null);

  const { sites, info, totals } = useMemo(() => {
    const info = new Map<string, { block: string; area: number; site: string }>();
    const sites: Site[] = [];
    for (const plan of PLANS) {
      const place = LAYOUT[plan.slug];
      if (!place) continue;
      let count = 0;
      let area = 0;
      for (const b of plan.blocks)
        for (const l of b.lots) {
          info.set(l.code, { block: b.name, area: l.area, site: plan.slug });
          count++;
          area += l.area;
        }
      sites.push({ plan, n: sites.length + 1, ...place, count, area });
    }
    const totals = sites.reduce((t, s) => ({ count: t.count + s.count, area: t.area + s.area }), { count: 0, area: 0 });
    return { sites, info, totals };
  }, []);

  // Lots appear one after another across both sites, like the plans being drawn.
  let order = 0;

  return (
    <div>
      <p
        className="login-enter font-mono text-[0.6875rem] tracking-[0.24em] text-grey uppercase"
        style={{ animationDelay: "120ms" }}
      >
        {sites.length > 1 ? "Site maps" : "Site map"}
      </p>
      <h2
        className="login-enter mt-3 mb-10 text-[2.5rem] leading-none font-semibold tracking-[-0.02em] 2xl:text-[3.25rem]"
        style={{ animationDelay: "180ms" }}
      >
        {sites.length > 1 ? sites[0].plan.location : sites[0]?.plan.name}
      </h2>

      <svg
        viewBox={`${FRAME.x} ${FRAME.y} ${FRAME.width} ${FRAME.height}`}
        // Short windows cap the height; the picture stays whole and centred in what's left.
        className="max-h-[calc(100dvh-25rem)] min-h-56 w-full"
        style={{ aspectRatio: `${FRAME.width} / ${FRAME.height}` }}
        aria-hidden
        onMouseLeave={() => setHovered(null)}
      >
        <defs>
          <pattern id="login-easement" width="2.4" height="2.4" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
            <rect width="2.4" height="2.4" fill="#111111" />
            <line x1="0" y1="0" x2="0" y2="2.4" stroke="#222222" strokeWidth="0.5" />
          </pattern>
        </defs>

        {sites.map((site) => {
          const here = hovered?.site === site.plan.slug;
          const [cx, cy] = site.caption;
          return (
            <g key={site.plan.slug}>
              <g transform={`translate(${site.at[0]} ${site.at[1]})`}>
                {/* Roads, easement and land outside the sale: quiet, so the lots read first */}
                {site.plan.map.others.map((s) => (
                  <path
                    key={s.code}
                    d={s.path}
                    vectorEffect="non-scaling-stroke"
                    strokeWidth={1}
                    strokeDasharray={s.kind === "EXCLUDED" ? "6 3 1 3" : undefined}
                    className={cn(
                      "site-lot pointer-events-none",
                      s.kind === "ROAD" && "fill-[#101010] stroke-[#222222]",
                      s.kind === "EASEMENT" && "fill-[url(#login-easement)] stroke-[#262626]",
                      s.kind === "EXCLUDED" && "fill-transparent stroke-ink-3",
                    )}
                    style={{ animationDelay: "0ms" }}
                  />
                ))}

                {/* Lots */}
                {site.plan.map.lots.map((s) => {
                  const lot = info.get(s.code);
                  const active = hovered?.code === s.code;
                  return (
                    <path
                      key={s.code}
                      d={s.path}
                      vectorEffect="non-scaling-stroke"
                      strokeWidth={1}
                      strokeLinejoin="round"
                      onMouseEnter={() => lot && setHovered({ code: s.code, ...lot })}
                      className={cn(
                        "site-lot cursor-crosshair",
                        active
                          ? "fill-cherry stroke-cherry transition-colors duration-150"
                          : "fill-[#202020] stroke-[#3d3d3d] transition-colors duration-300 hover:fill-[#2c2c2c]",
                      )}
                      style={{ animationDelay: `${120 + order++ * 14}ms` }}
                    />
                  );
                })}
              </g>

              {/* The site's name, in the open ground beside it; white while you're on one of its lots */}
              <g
                className="login-enter pointer-events-none font-mono uppercase"
                style={{ animationDelay: "500ms" }}
                textAnchor={site.align}
              >
                <text x={cx} y={cy} className={cn("text-[6px] tracking-[0.16em] transition-colors", here ? "fill-white" : "fill-silver")}>
                  <tspan className="fill-grey">{String(site.n).padStart(2, "0")}</tspan> {site.plan.name}
                </text>
                <text x={cx} y={cy + 9.5} className="fill-grey text-[4.6px] tracking-[0.12em]">
                  {site.count} lots · {fmt.format(Math.round(site.area))} sq.m.
                </text>
              </g>
            </g>
          );
        })}

        {/* North arrow and scale, in the open corner at the bottom right */}
        <g transform="translate(338 206)" className="pointer-events-none">
          <path d="M0 -7 L2.6 2 L0 0.6 L-2.6 2 Z" className="fill-silver" />
          <text y={-8.6} textAnchor="middle" className="fill-silver font-mono text-[3px] font-semibold">
            N
          </text>
        </g>
        <g transform="translate(300 220)" className="pointer-events-none">
          <rect x={0} y={-1.2} width={10} height={1.2} className="fill-silver" />
          <rect x={10} y={-1.2} width={10} height={1.2} className="fill-ink stroke-silver" strokeWidth={0.2} />
          {[0, 10, 20].map((m) => (
            <text key={m} x={m} y={-2.6} textAnchor="middle" className="fill-grey font-mono text-[3.2px]">
              {m === 20 ? "20 m" : m}
            </text>
          ))}
        </g>
      </svg>

      {/* Readout under the map */}
      <div className="mt-6 flex h-5 items-center gap-3 font-mono text-[0.6875rem] tracking-[0.16em] text-silver uppercase">
        <span className={`size-2 transition-colors ${hovered ? "bg-cherry" : "bg-ink-3"}`} />
        {hovered ? (
          <span>
            Lot {hovered.code} <span className="text-grey">·</span> Block {hovered.block}{" "}
            <span className="text-grey">·</span> {fmt.format(hovered.area)} sq.m.
          </span>
        ) : (
          <span>
            {sites.length} {sites.length === 1 ? "subdivision" : "subdivisions"} <span className="text-grey">·</span>{" "}
            {totals.count} lots <span className="text-grey">·</span> {fmt.format(Math.round(totals.area))} sq.m.
          </span>
        )}
      </div>
    </div>
  );
}
