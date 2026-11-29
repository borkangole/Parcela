"use client";

// The subdivisions on real satellite imagery (Esri World Imagery), with each plan drawn on top:
// lots in their status colours, roads, the excluded area, lot letters, a north arrow and a
// scale. A slider fades the plans to compare them with the ground.
// Where a plan sits comes from its project's placement (src/data/<project>.ts, via the seed).
//
// With more than one site (the Lots page) it can open on all of them: each site carries a
// name tag while you're zoomed out, and a switch at the top flies between them. Choosing a
// site other than the current project switches the project, so the table below follows.
//
// Loaded only when someone opens the Satellite view, so imagery is only fetched when used.
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MapShape, ProjectPlan } from "@/data/plan-types";
import { planFor, shortLotCode } from "@/data/projects";
import { planCorners, planToLatLng, shapeToLatLngs } from "@/lib/geo";
import { cn } from "@/lib/utils";
import type { LotStatus } from "./lot-status";
import { type Lot, LotReadout, MAP_HEIGHT, type MapSelection, type MapSite } from "./site-map";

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
// Zoomed out, the lines thin and open lots brighten, so a whole site reads as one bright patch
// on the photo, with its sold and reserved lots still showing in their colours.
const FAR_LINE: L.PathOptions = { weight: 0.5, opacity: 0.7 };
const FAR_FILL: Partial<Record<LotStatus, L.PathOptions>> = { AVAILABLE: { fillOpacity: 0.5 } };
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
// Zoomed out past this (pixels per metre), a site is too small for its letters: show the
// site's name tag instead, and draw the lot lines finer so the site reads as one patch.
const FAR = 1;
// Room around a site when flying to it, and around all of them (the top leaves space for the tags).
const SITE_PAD: L.FitBoundsOptions = { padding: [32, 32], maxZoom: 19 };
const ALL_PAD: L.FitBoundsOptions = { paddingTopLeft: [56, 112], paddingBottomRight: [56, 40], maxZoom: 19 };
// The same height as the plan view (MAP_HEIGHT in site-map.tsx), so switching views doesn't jump.
const HEIGHT = MAP_HEIGHT;

type Site = MapSite & { plan: ProjectPlan };
type Hover = { lot: Lot; site: string | null };

export function SatelliteMap({
  sites,
  current,
  overview = false,
  onSite,
  selected,
  onSelect,
  dimmed,
  size = "compact",
}: {
  /** Every site to draw. Clicks, the open lot and filters apply to the current one. */
  sites: MapSite[];
  /** The current project's slug. */
  current: string;
  /** Open on all the sites rather than the current one. */
  overview?: boolean;
  /** Called when someone picks another site (and the lot they clicked in it, if any). */
  onSite?: (slug: string, lot?: string) => void;
  size?: "compact" | "large";
} & MapSelection) {
  const drawn = useMemo(
    () =>
      sites.flatMap((s): Site[] => {
        const plan = planFor(s.slug);
        return plan ? [{ ...s, plan }] : [];
      }),
    [sites],
  );
  const here = drawn.find((s) => s.slug === current) ?? drawn[0];

  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const planPane = useRef<HTMLElement | null>(null);
  const renderer = useRef<L.SVG | null>(null);
  // The latest values, for Leaflet's handlers, without rebuilding the map when they change.
  const latest = useRef({ drawn, current, onSelect, onSite });
  useEffect(() => {
    latest.current = { drawn, current, onSelect, onSite };
  }, [drawn, current, onSelect, onSite]);
  const first = useRef({ drawn, current, overview });
  // The site we're flying to after a click here, so the project switch doesn't fly there twice.
  const aimed = useRef<string | null>(null);

  const [hover, setHover] = useState<Hover | null>(null);
  const [tilesFailed, setTilesFailed] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const [planOpacity, setPlanOpacity] = useState(1);
  const [far, setFar] = useState(false);
  // Which site fills the view ("all" when every site is in it), for the switch at the top.
  const [framed, setFramed] = useState<string | null>(null);

  const flyTo = useCallback((slug: string) => {
    const map = mapRef.current;
    const list = latest.current.drawn;
    if (!map || !list.length) return;
    if (slug === "all") {
      map.flyToBounds(boundsOf(list), { ...ALL_PAD, duration: 1.1 });
    } else {
      const site = list.find((s) => s.slug === slug);
      if (site) map.flyToBounds(boundsOf([site]), { ...SITE_PAD, duration: 1.1 });
    }
  }, []);

  /** Show a site (or "all"); another project's site also becomes the current project. */
  const goTo = useCallback(
    (slug: string, lot?: string) => {
      flyTo(slug);
      const { current: now, onSite: pick, onSelect: select } = latest.current;
      if (slug === "all") return;
      if (slug !== now) {
        aimed.current = slug;
        pick?.(slug, lot);
      } else if (lot) {
        select?.(lot);
      }
    },
    [flyTo],
  );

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

    // The plans get their own layer, so the slider can fade all of them at once.
    const pane = map.createPane("plan");
    pane.style.zIndex = "450";
    planPane.current = pane;
    const svg = L.svg({ pane: "plan", padding: 0.5 });
    renderer.current = svg;

    // Bottom right, stacked: north arrow, scale, map credits.
    L.control.scale({ metric: true, imperial: false, position: "bottomright", maxWidth: 120 }).addTo(map);
    const north = new L.Control({ position: "bottomright" });
    north.onAdd = () => {
      const el = L.DomUtil.create("div");
      el.setAttribute("aria-hidden", "true");
      el.style.cssText =
        "display:flex;flex-direction:column;align-items:center;gap:1px;padding:5px 7px 4px;border-radius:8px;" +
        "background:rgb(255 255 255 / .92);color:#0b0b0b;font:600 10px/1 var(--font-mono);box-shadow:0 1px 4px rgb(0 0 0 / .25);";
      el.innerHTML = '<span>N</span><svg viewBox="-3 -7 6 9.5" width="12" height="19"><path d="M0 -7 L2.6 2 L0 0.6 L-2.6 2 Z" fill="currentColor"/></svg>';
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
      el.style.setProperty("--site-display", pxPerMetre < FAR ? "grid" : "none");
      setFar(pxPerMetre < FAR);
    };
    map.on("zoom zoomend viewreset", sizeText);

    // Which site is in view: all of them, one of them, or neither (panned away).
    const whatsFramed = () => {
      const view = map.getBounds();
      const list = latest.current.drawn;
      const inside = list.filter((s) => view.contains(boundsOf([s]).getCenter()));
      setFramed(list.length > 1 && inside.length === list.length ? "all" : inside.length === 1 ? inside[0].slug : null);
    };
    map.on("moveend", whatsFramed);

    map.on("focus", () => map.scrollWheelZoom.enable());
    map.on("blur", () => map.scrollWheelZoom.disable());

    const start = first.current;
    const own = start.drawn.find((s) => s.slug === start.current) ?? start.drawn[0];
    if (start.overview && start.drawn.length > 1) map.fitBounds(boundsOf(start.drawn), ALL_PAD);
    else if (own) map.fitBounds(boundsOf([own]), { ...SITE_PAD, maxZoom: 18 });
    // The drawing layer exists once the map has a view; then it gets the plan's hatches.
    svg.addTo(map);
    addPatterns((svg as unknown as { _container: SVGSVGElement })._container);
    sizeText();
    whatsFramed();

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // When the project changes elsewhere (the sidebar), fly to it, unless we're already on the way.
  const shown = useRef(current);
  useEffect(() => {
    if (shown.current === current) return;
    shown.current = current;
    if (aimed.current === current) {
      aimed.current = null;
      return;
    }
    flyTo(current);
  }, [current, flyTo]);

  // The plans: roads and excluded land first, then the lots in status colours, then letters,
  // then each site's name tag (for when you're zoomed out).
  useEffect(() => {
    const map = mapRef.current;
    const svg = renderer.current;
    if (!map || !svg) return;
    const group = L.layerGroup().addTo(map);
    let open: L.Polygon | null = null;

    for (const site of drawn) {
      const mine = site.slug === current;
      const mapSize = site.plan.map.size;
      const { placement } = site;
      const byCode = new Map(site.lots.map((l) => [l.code, l]));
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

      for (const s of site.plan.map.others) {
        if (!s.kind) continue;
        L.polygon(shapeToLatLngs(placement, mapSize, s.path), { renderer: svg, interactive: false, ...OTHER_STYLE[s.kind] }).addTo(group);
        const name = s.name ?? OTHER_NAME[s.kind];
        if (name) label(s.label, name, AREA_TEXT);
      }

      for (const s of site.plan.map.lots) {
        const lot = byCode.get(s.code);
        const status: LotStatus = lot?.status ?? "UNAVAILABLE";
        const faint = mine && dimmed?.has(s.code);
        const style: L.PathOptions = {
          renderer: svg,
          ...LOT_LINE,
          ...(far ? FAR_LINE : {}),
          ...LOT_STYLE[status],
          ...(far ? FAR_FILL[status] : {}),
          ...(faint ? { opacity: 0.3, fillOpacity: 0.05 } : {}),
        };
        const poly = L.polygon(shapeToLatLngs(placement, mapSize, s.path), style).addTo(group);
        const on = () => {
          poly.setStyle({ weight: far ? 1.5 : 2.75, opacity: 1, fillOpacity: Math.min((style.fillOpacity ?? 0) + 0.15, 0.9) });
          setHover(lot ? { lot, site: drawn.length > 1 ? site.name : null } : null);
        };
        const off = () => {
          poly.setStyle(style);
          open?.bringToFront();
          setHover(null);
        };
        poly.on("mouseover", on).on("mouseout", off).on("click", () => {
          on();
          if (!lot) return;
          if (mine) latest.current.onSelect?.(s.code);
          else goTo(site.slug, s.code);
        });
        if (mine && s.code === selected) open = poly;
        if (!far) label(s.label, shortLotCode(s.code), faint ? `${LOT_TEXT}opacity:.35;` : LOT_TEXT);
      }

      // Where each site is when zoomed out: a cherry pin on its middle with its name tag above.
      // Only with more than one site to tell apart.
      if (drawn.length > 1) {
        const corners = planCorners(placement, mapSize);
        const lat = corners.reduce((n, c) => n + c[0], 0) / corners.length;
        const lng = corners.reduce((n, c) => n + c[1], 0) / corners.length;
        const free = site.lots.filter((l) => l.status === "AVAILABLE").length;
        L.marker([lat, lng], {
          keyboard: true,
          title: `Show ${site.name}`,
          riseOnHover: true,
          zIndexOffset: 200_000,
          icon: L.divIcon({ className: "", iconSize: [0, 0], html: sitePin(site.name, free, site.lots.length, mine) }),
        })
          .on("click", () => goTo(site.slug))
          .addTo(group);
      }
    }

    // The open lot, outlined on top of its neighbours, as on the plan.
    if (open) {
      L.polygon(open.getLatLngs() as L.LatLng[][], { renderer: svg, interactive: false, fill: false, color: WHITE, weight: 3.5, opacity: 1 }).addTo(group);
    }
    return () => {
      group.remove();
    };
  }, [drawn, current, selected, dimmed, far, goTo]);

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
        <div
          ref={box}
          className="satellite-map h-full w-full"
          aria-label={drawn.length > 1 ? `Satellite map of ${drawn.map((s) => s.name).join(" and ")}` : `Satellite map of ${here?.name ?? "the site"}`}
        />

        {drawn.length > 1 ? (
          <div
            role="group"
            aria-label="Show on the map"
            className="absolute top-3 right-3 z-[1000] flex max-w-[calc(100%-4.5rem)] overflow-x-auto rounded-lg bg-white/92 p-0.5 shadow-[0_1px_4px_rgb(0_0_0/0.25)] backdrop-blur-sm"
          >
            <SiteButton active={framed === "all"} onClick={() => goTo("all")}>
              {drawn.length === 2 ? "Both sites" : "All sites"}
            </SiteButton>
            {drawn.map((s) => (
              <SiteButton key={s.slug} active={framed === s.slug} onClick={() => goTo(s.slug)}>
                {s.name}
              </SiteButton>
            ))}
          </div>
        ) : null}

        <label className="absolute bottom-3 left-3 z-[1000] flex items-center gap-2 rounded-lg bg-white/92 px-2.5 py-1.5 text-[0.75rem] font-medium text-ink shadow-[0_1px_4px_rgb(0_0_0/0.25)] backdrop-blur-sm">
          Plan
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={Math.round(planOpacity * 100)}
            onChange={(e) => setPlanOpacity(Number(e.target.value) / 100)}
            aria-label="How strongly the plan covers the photo"
            className="h-1 w-20 accent-ink"
          />
        </label>

        {tilesFailed ? (
          <div className="absolute inset-x-3 bottom-14 z-[1000] rounded-md bg-ink/90 px-4 py-3 text-[0.8125rem] text-white">
            The satellite imagery didn&apos;t load. Check that the ArcGIS key in <code>.env</code> is correct, hasn&apos;t
            expired, and allows this address.
            {reason ? <span className="mt-1.5 block font-mono text-[0.75rem] text-silver">{reason}</span> : null}
          </div>
        ) : null}
      </div>

      <LotReadout lot={hover?.lot ?? null} site={hover?.site} />
    </div>
  );
}

function SiteButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "h-7 shrink-0 rounded-md px-2.5 text-[0.75rem] font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ink",
        active ? "bg-ink text-white" : "text-grey hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}

/** The box around some sites' plans. */
function boundsOf(sites: Site[]) {
  return L.latLngBounds(sites.flatMap((s) => planCorners(s.placement, s.plan.map.size)));
}

/**
 * A site's pin and name tag, anchored on the site's middle. Styled inline, like the lot letters,
 * because Leaflet builds these elements itself. Shown only while zoomed out (--site-display).
 */
function sitePin(name: string, free: number, total: number, current: boolean) {
  const dot = current
    ? '<span style="display:inline-block;width:7px;height:7px;margin:0 6px 1px 0;border-radius:50%;background:#c8102e;vertical-align:middle"></span>'
    : "";
  return (
    '<span style="position:absolute;left:0;top:0;display:var(--site-display,none);cursor:pointer">' +
    // A soft shadow where the pin touches the ground.
    '<span style="position:absolute;left:-8px;top:-3px;width:16px;height:6px;border-radius:50%;background:rgb(0 0 0 / .45);filter:blur(1.5px)"></span>' +
    '<svg viewBox="0 0 24 32" width="30" height="40" style="position:absolute;left:-15px;top:-40px;overflow:visible;filter:drop-shadow(0 2px 3px rgb(0 0 0 / .45))">' +
    '<path d="M12 .75C5.8.75.75 5.6.75 11.7c0 8.2 11.25 19.4 11.25 19.4S23.25 19.9 23.25 11.7C23.25 5.6 18.2.75 12 .75Z" fill="#c8102e" stroke="#fff" stroke-width="1.5"/>' +
    '<circle cx="12" cy="11.6" r="4.2" fill="#fff"/></svg>' +
    '<span class="site-tag" style="position:absolute;left:0;bottom:48px;transform:translateX(-50%);display:grid;gap:1px;padding:6px 10px 7px;' +
    'border-radius:8px;background:#fff;color:#0b0b0b;white-space:nowrap;text-align:left;box-shadow:0 2px 10px rgb(0 0 0 / .35)">' +
    `<span style="font:600 12.5px/1.25 var(--font-sans)">${dot}${escapeHtml(name)}</span>` +
    `<span style="font:500 10.5px/1.3 var(--font-mono);letter-spacing:.02em;color:#6b6b6b">${free} of ${total} available</span>` +
    '<span style="position:absolute;left:50%;bottom:-4px;width:9px;height:9px;background:#fff;transform:translateX(-50%) rotate(45deg);border-radius:0 0 2px 0"></span>' +
    "</span></span>"
  );
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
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
