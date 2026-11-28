"use client";

// Costa Preciosa on real satellite imagery (Esri World Imagery), with the lots drawn on top
// in their status colours. Where the plan sits comes from MAP_PLACEMENT (src/data/costa-preciosa.ts).
//
// Loaded only when someone opens the Satellite view, so imagery is only fetched when used.
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useMemo, useRef, useState } from "react";
import { LOT_SHAPES } from "@/data/costa-preciosa-map";
import { type Placement, planCorners, shapeToLatLngs } from "@/lib/geo";
import { cn } from "@/lib/utils";
import type { LotStatus } from "./lot-status";
import { type Lot, LotReadout, type MapSelection } from "./site-map";

const KEY = process.env.NEXT_PUBLIC_ARCGIS_API_KEY;
const SERVICE = "https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer";
const IMAGERY = `${SERVICE}/tile/{z}/{y}/{x}`;
const ATTRIBUTION =
  'Powered by <a href="https://www.esri.com" target="_blank" rel="noreferrer">Esri</a> | Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community';

const INK = "#0b0b0b";
const CHERRY = "#c8102e";
const LOT_STYLE: Record<LotStatus, L.PathOptions> = {
  AVAILABLE: { fillColor: "#ffffff", fillOpacity: 0.06 },
  RESERVED: { fillColor: INK, fillOpacity: 0.6 },
  SOLD: { fillColor: CHERRY, fillOpacity: 0.7 },
  UNAVAILABLE: { fillColor: "#d9d9d9", fillOpacity: 0.35, dashArray: "3 3" },
};
const LINE: L.PathOptions = { color: "#ffffff", weight: 1, opacity: 0.85 };
// Keep in step with the loading placeholder in site-map-panel.tsx.
const HEIGHT = { compact: "h-[20rem]", large: "h-[26rem] sm:h-[34rem]" } as const;

export function SatelliteMap({
  lots,
  placement,
  selected,
  onSelect,
  dimmed,
  size = "compact",
}: { lots: Lot[]; placement: Placement; size?: "compact" | "large" } & MapSelection) {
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

    map.on("focus", () => map.scrollWheelZoom.enable());
    map.on("blur", () => map.scrollWheelZoom.disable());

    map.fitBounds(planCorners(first.current), { padding: [32, 32], maxZoom: 18 });

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // The lots in status colours.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const group = L.layerGroup().addTo(map);

    let open: L.Polygon | null = null;
    for (const s of LOT_SHAPES) {
      const lot = byCode.get(s.code);
      const faint = dimmed?.has(s.code);
      const style: L.PathOptions = {
        ...LINE,
        ...LOT_STYLE[lot?.status ?? "UNAVAILABLE"],
        ...(faint ? { opacity: 0.3, fillOpacity: 0 } : {}),
        ...(s.code === selected ? { weight: 3.5, opacity: 1 } : {}),
      };
      const poly = L.polygon(shapeToLatLngs(placement, s.path), style)
        .bindTooltip(s.code.replace("466-", ""), { sticky: true, direction: "top", offset: [0, -10], className: "lot-tip" })
        .addTo(group);
      const on = () => {
        poly.setStyle({ weight: 2.5, fillOpacity: Math.max((style.fillOpacity ?? 0) + 0.25, 0.3) }).bringToFront();
        setHover(lot ?? null);
      };
      const off = () => {
        poly.setStyle(style);
        if (open) open.bringToFront();
        setHover(null);
      };
      poly.on("mouseover", on).on("mouseout", off).on("click", () => {
        on();
        if (lot) selectRef.current?.(s.code);
      });
      if (s.code === selected) open = poly;
    }
    open?.bringToFront();
    return () => {
      group.remove();
    };
  }, [placement, byCode, selected, dimmed]);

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
      <div className="relative isolate overflow-hidden rounded-md border border-border/80 bg-ink-2">
        <div ref={box} className={cn("satellite-map w-full", HEIGHT[size])} aria-label="Satellite map of Costa Preciosa" />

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
