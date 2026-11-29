"use client";

// A subdivision on real satellite imagery (Esri World Imagery), with the plan drawn on top:
// lots in their status colours, roads, the excluded area, lot letters, a north arrow and a
// scale. A slider fades the plan to compare it with the ground.
// Where the plan sits comes from the project's placement (src/data/<project>.ts, via the seed).
//
// Loaded only when someone opens the Satellite view, so imagery is only fetched when used.
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useMemo, useRef, useState } from "react";
import type { MapShape, ProjectPlan } from "@/data/plan-types";
import { shortLotCode } from "@/data/projects";
import { type Placement, planCorners, planToLatLng, shapeToLatLngs } from "@/lib/geo";
import { cn } from "@/lib/utils";
import type { LotStatus } from "./lot-status";
import { type Lot, LotReadout, MAP_HEIGHT, type MapSelection } from "./site-map";

const KEY = process.env.NEXT_PUBLIC_ARCGIS_API_KEY;
const SERVICE = "https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer";
const IMAGERY = `${SERVICE}/tile/{z}/{y}/{x}`;
const ATTRIBUTION =
  'Powered by <a href="https://www.esri.com" target="_blank" rel="noreferrer">Esri</a> | Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community';

// Drawn for a photo, not paper: crisp white lines and the ground showing through. Status
// colours match the Plan view (reserved = ink, sold = cherry), so both read the same.
const INK = "#0b0b0b";
const CHERRY = "#c8102e";
const WHITE = "#ffffff";
const LOT_STYLE: Record<LotStatus, L.PathOptions> = {
  AVAILABLE: { fillColor: WHITE, fillOpacity: 0.12 },
  RESERVED: { fillColor: INK, fillOpacity: 0.72 },
  SOLD: { fillColor: CHERRY, fillOpacity: 0.8 },
  UNAVAILABLE: { fillColor: "url(#sat-hatch)", fillOpacity: 1 },
};
const LOT_LINE: L.PathOptions = { color: WHITE, opacity: 0.95, weight: 1.25, lineJoin: "round" };
const OTHER_STYLE: Record<NonNullable<MapShape["kind"]>, L.PathOptions> = {
  ROAD: { fillColor: WHITE, fillOpacity: 0.2, color: WHITE, opacity: 0.35, weight: 0.75 },
  EASEMENT: { fillColor: "url(#sat-easement)", fillOpacity: 1, stroke: false },
  EXCLUDED: { fill: false, color: WHITE, opacity: 0.75, weight: 1.25, dashArray: "6 5" },
};
// Letters: white with a soft dark halo, readable over trees and roofs. Written inline (not in a
// stylesheet) because Leaflet builds these elements itself. Sizes follow --lot-text, set on zoom.
const TEXT_BASE =
  "position:absolute;left:0;top:0;transform:translate(-50%,-50%);white-space:nowrap;line-height:1;" +
  "font-family:var(--font-mono);color:#fff;display:var(--label-display,block);" +
  "text-shadow:0 0 2px rgb(0 0 0 / .9),0 0 6px rgb(0 0 0 / .55);";
const LOT_TEXT = `${TEXT_BASE}font-size:max(7px,var(--lot-text,11px));font-weight:600;letter-spacing:.02em;`;
const AREA_TEXT = `${TEXT_BASE}font-size:max(7px,var(--area-text,11px));font-weight:500;letter-spacing:.24em;text-transform:uppercase;color:rgb(255 255 255 / .9);`;
// Only the excluded area is named, as on the plan (where the road name sits under the lots).
const OTHER_NAME: Partial<Record<NonNullable<MapShape["kind"]>, string>> = { EXCLUDED: "Excluded area" };
// Text sizes in metres on the ground (a little larger than on the plan, for the photo),
// so letters grow when you zoom in.
const LOT_TEXT_M = 2.6;
const AREA_TEXT_M = 2.6;
// The same height as the plan view (MAP_HEIGHT in site-map.tsx), so switching views doesn't jump.
const HEIGHT = MAP_HEIGHT;

export function SatelliteMap({
  plan,
  lots,
  placement,
  selected,
  onSelect,
  dimmed,
  size = "compact",
}: { plan: ProjectPlan; lots: Lot[]; placement: Placement; size?: "compact" | "large" } & MapSelection) {
  const mapSize = plan.map.size;
  const box = useRef<HTMLDivElement>(null);
  // The latest click handler, without redrawing every lot when it changes.
  const selectRef = useRef(onSelect);
  useEffect(() => {
    selectRef.current = onSelect;
  }, [onSelect]);
  const mapRef = useRef<L.Map | null>(null);
  const first = useRef(placement);
  const [hover, setHover] = useState<Lot | null>(null);
  const [tilesFailed, setTilesFailed] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const [planOpacity, setPlanOpacity] = useState(1);
  const planPane = useRef<HTMLElement | null>(null);
  const renderer = useRef<L.SVG | null>(null);

  const byCode = useMemo(() => new Map(lots.map((l) => [l.code, l])), [lots]);

  // The map itself: created once, removed when the view closes.
  useEffect(() => {
    if (!box.current || !KEY) return;
    const map = L.map(box.current, {
      minZoom: 3,
      maxZoom: 20,
      zoomSnap: 0.5,
      scrollWheelZoom: false, // the page scrolls; click the map first to zoom with the wheel
    });
    map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noreferrer">Leaflet</a>');

    // Esri has sharp photos to different zooms in different places. Ask for the closest
    // zoom first; if this area has none at that zoom, step back and enlarge the photos instead.
    let native = 19;
    let failed = 0;
    const loadedAt = new Set<number>();
    const imagery = L.tileLayer(`${IMAGERY}?token=${encodeURIComponent(KEY)}`, {
      maxNativeZoom: native,
      maxZoom: 20,
      attribution: ATTRIBUTION,
    });
    imagery
      .on("tileload", (e: L.TileEvent) => {
        loadedAt.add(e.coords.z);
        setTilesFailed(false);
      })
      .on("tileerror", (e: L.TileErrorEvent) => {
        const z = e.coords.z;
        if (z > 15 && z <= native && !loadedAt.has(z)) {
          native = z - 1;
          imagery.options.maxNativeZoom = native;
          imagery.redraw();
          return;
        }
        failed++;
        if (!loadedAt.size && failed === 4) {
          setTilesFailed(true);
          explainFailure().then(setReason);
        }
      })
      .addTo(map);

    // The plan gets its own layer, so the slider can fade all of it at once.
    const pane = map.createPane("plan");
    pane.style.zIndex = "450";
    planPane.current = pane;
    const svg = L.svg({ pane: "plan", padding: 0.5 });
    renderer.current = svg;

    // Above the map credits, which can fill the bottom edge on a small map.
    L.control.scale({ metric: true, imperial: false, position: "bottomright", maxWidth: 120 }).addTo(map);
    const north = new L.Control({ position: "topright" });
    north.onAdd = () => {
      const el = L.DomUtil.create("div");
      el.setAttribute("aria-hidden", "true");
      el.style.cssText =
        "display:flex;flex-direction:column;align-items:center;gap:1px;padding:6px 8px 5px;border-radius:8px;" +
        "background:rgb(255 255 255 / .92);color:#0b0b0b;font:600 10px/1 var(--font-mono);box-shadow:0 1px 4px rgb(0 0 0 / .25);";
      el.innerHTML = '<span>N</span><svg viewBox="-3 -7 6 9.5" width="14" height="22"><path d="M0 -7 L2.6 2 L0 0.6 L-2.6 2 Z" fill="#0b0b0b"/></svg>';
      return el;
    };
    north.addTo(map);

    // Letters are sized in metres: work out how many pixels a metre is at this zoom.
    const sizeText = () => {
      const c = map.getCenter();
      const a = map.latLngToContainerPoint(c);
      const b = map.latLngToContainerPoint(L.latLng(c.lat + 10 / 111_320, c.lng));
      const pxPerMetre = Math.abs(a.y - b.y) / 10;
      const el = map.getContainer();
      el.style.setProperty("--lot-text", `${(LOT_TEXT_M * pxPerMetre).toFixed(1)}px`);
      el.style.setProperty("--area-text", `${(AREA_TEXT_M * pxPerMetre).toFixed(1)}px`);
      // Lots narrower than about 12 px can't hold a letter: hide them rather than overlap.
      el.style.setProperty("--label-display", pxPerMetre >= 1.5 ? "block" : "none");
    };
    map.on("zoom zoomend viewreset", sizeText);

    map.on("focus", () => map.scrollWheelZoom.enable());
    map.on("blur", () => map.scrollWheelZoom.disable());

    map.fitBounds(planCorners(first.current, mapSize), { padding: [32, 32], maxZoom: 18 });
    // The drawing layer exists once the map has a view; then it gets the plan's hatches.
    svg.addTo(map);
    addPatterns((svg as unknown as { _container: SVGSVGElement })._container);
    sizeText();

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // The plan: roads and excluded land first, then the lots in status colours, then letters.
  useEffect(() => {
    const map = mapRef.current;
    const svg = renderer.current;
    if (!map || !svg) return;
    const group = L.layerGroup().addTo(map);
    const label = (at: [number, number], text: string, css: string) =>
      L.marker(planToLatLng(placement, mapSize, at), {
        pane: "plan",
        interactive: false,
        keyboard: false,
        // Leaflet stacks markers by their height on screen, which puts labels near the top
        // behind the drawing. Lift them all above it.
        zIndexOffset: 100_000,
        icon: L.divIcon({ className: "", html: `<span style="${css}">${text}</span>`, iconSize: [0, 0] }),
      }).addTo(group);

    for (const s of plan.map.others) {
      if (!s.kind) continue;
      L.polygon(shapeToLatLngs(placement, mapSize, s.path), { renderer: svg, interactive: false, ...OTHER_STYLE[s.kind] }).addTo(group);
      const name = s.name ?? OTHER_NAME[s.kind];
      if (name) label(s.label, name, AREA_TEXT);
    }

    let open: L.Polygon | null = null;
    for (const s of plan.map.lots) {
      const lot = byCode.get(s.code);
      const status: LotStatus = lot?.status ?? "UNAVAILABLE";
      const faint = dimmed?.has(s.code);
      const style: L.PathOptions = {
        renderer: svg,
        ...LOT_LINE,
        ...LOT_STYLE[status],
        ...(faint ? { opacity: 0.3, fillOpacity: 0.05 } : {}),
      };
      const poly = L.polygon(shapeToLatLngs(placement, mapSize, s.path), style).addTo(group);
      const on = () => {
        poly.setStyle({ weight: 2.75, opacity: 1, fillOpacity: Math.min((style.fillOpacity ?? 0) + 0.15, 0.9) });
        setHover(lot ?? null);
      };
      const off = () => {
        poly.setStyle(style);
        open?.bringToFront();
        setHover(null);
      };
      poly.on("mouseover", on).on("mouseout", off).on("click", () => {
        on();
        if (lot) selectRef.current?.(s.code);
      });
      if (s.code === selected) open = poly;
      label(s.label, shortLotCode(s.code), faint ? `${LOT_TEXT}opacity:.35;` : LOT_TEXT);
    }
    // The open lot, outlined on top of its neighbours, as on the plan.
    if (open) {
      L.polygon(open.getLatLngs() as L.LatLng[][], { renderer: svg, interactive: false, fill: false, color: WHITE, weight: 3.5, opacity: 1 }).addTo(group);
    }
    return () => {
      group.remove();
    };
  }, [plan, mapSize, placement, byCode, selected, dimmed]);

  useEffect(() => {
    if (planPane.current) planPane.current.style.opacity = String(planOpacity);
  }, [planOpacity]);

  if (!KEY) {
    return (
      <div className={cn(HEIGHT[size], "flex items-center justify-center rounded-md border border-dashed border-border bg-muted/40 px-6 text-center")}>
        <p className="max-w-sm text-[0.8125rem] text-grey">
          Satellite view needs an ArcGIS key. Add <code className="text-ink">NEXT_PUBLIC_ARCGIS_API_KEY</code> to{" "}
          <code className="text-ink">.env</code> and restart the app.
        </p>
      </div>
    );
  }

  return (
    <div>
      {/* The height goes on the frame (border included), so it matches the plan view exactly. */}
      <div className={cn("relative isolate overflow-hidden rounded-md border border-border/80 bg-ink-2", HEIGHT[size])}>
        <div ref={box} className="satellite-map h-full w-full" aria-label={`Satellite map of ${plan.name}`} />

        <label className="absolute top-3 left-14 z-[1000] flex items-center gap-2 rounded-md bg-white/90 px-2.5 py-1.5 text-[0.75rem] text-ink shadow-sm">
          Plan
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={Math.round(planOpacity * 100)}
            onChange={(e) => setPlanOpacity(Number(e.target.value) / 100)}
            aria-label="How strongly the plan covers the photo"
            className="h-1 w-24 accent-ink"
          />
        </label>

        {tilesFailed ? (
          <div className="absolute inset-x-3 bottom-8 z-[1000] rounded-md bg-ink/90 px-4 py-3 text-[0.8125rem] text-white">
            The satellite imagery didn&apos;t load. Check that the ArcGIS key in <code>.env</code> is correct, hasn&apos;t
            expired, and allows this address.
            {reason ? <span className="mt-1.5 block font-mono text-[0.75rem] text-silver">{reason}</span> : null}
          </div>
        ) : null}
      </div>

      <LotReadout lot={hover} />
    </div>
  );
}

/** Hatches for on-hold lots and the easement, in white for the photo, in the map's drawing layer. */
function addPatterns(svg: SVGSVGElement) {
  const ns = "http://www.w3.org/2000/svg";
  const defs = document.createElementNS(ns, "defs");
  defs.innerHTML =
    '<pattern id="sat-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">' +
    '<rect width="6" height="6" fill="#ffffff" fill-opacity="0.1"/><line x1="0" y1="0" x2="0" y2="6" stroke="#ffffff" stroke-opacity="0.7" stroke-width="1.5"/></pattern>' +
    '<pattern id="sat-easement" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">' +
    '<line x1="0" y1="0" x2="0" y2="7" stroke="#ffffff" stroke-opacity="0.35" stroke-width="1"/></pattern>';
  svg.prepend(defs);
}

/** Images don't say why they failed, so ask the service directly: Esri answers with the reason. */
async function explainFailure(): Promise<string> {
  try {
    const res = await fetch(`${SERVICE}?f=json&token=${encodeURIComponent(KEY ?? "")}`);
    const body = (await res.json().catch(() => null)) as { error?: { code?: number; message?: string; details?: string[] } } | null;
    const err = body?.error;
    if (err) return `Esri: ${[err.code, err.message, ...(err.details ?? [])].filter(Boolean).join(" · ")}`;
    return `Esri accepted the key (HTTP ${res.status}) but the tiles still failed.`;
  } catch {
    return "Couldn't reach Esri at all (offline, or blocked by the browser or network).";
  }
}
