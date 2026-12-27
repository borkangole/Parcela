"use client";

// Consolacion on real satellite imagery (Esri World Imagery), its lot lines drawn on top in
// thin white: a still picture for the landing page. Nothing can be clicked, and no lot's status
// shows (it's a public page). Without imagery (no key, or the tiles fail) the lines show on dark.
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useRef } from "react";
import { planFor } from "@/data/projects";
import { planCorners, shapeToLatLngs } from "@/lib/geo";

const KEY = process.env.NEXT_PUBLIC_ARCGIS_API_KEY;
const IMAGERY = "https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const ATTRIBUTION = "Powered by Esri | Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community";

export default function Satellite() {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const plan = planFor("consolacion");
    if (!box.current || !plan) return;
    const map = L.map(box.current, {
      zoomControl: false,
      dragging: false,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      boxZoom: false,
      keyboard: false,
      touchZoom: false,
      zoomSnap: 0.25,
    });
    map.attributionControl.setPrefix(false);
    if (KEY) {
      // Esri has sharp photos here to about zoom 19: past that, enlarge those.
      L.tileLayer(`${IMAGERY}?token=${encodeURIComponent(KEY)}`, {
        maxNativeZoom: 19,
        maxZoom: 20,
        attribution: ATTRIBUTION,
      }).addTo(map);
    }
    const { placement, map: drawn } = plan;
    for (const s of drawn.others) {
      L.polygon(shapeToLatLngs(placement, drawn.size, s.path), {
        interactive: false,
        color: "#ffffff",
        weight: 0.75,
        opacity: 0.45,
        fillColor: "#ffffff",
        fillOpacity: s.kind === "ROAD" ? 0.22 : 0,
        dashArray: s.kind === "EXCLUDED" ? "5 4" : undefined,
      }).addTo(map);
    }
    for (const s of drawn.lots) {
      L.polygon(shapeToLatLngs(placement, drawn.size, s.path), {
        interactive: false,
        color: "#ffffff",
        weight: 1,
        opacity: 0.9,
        fillColor: "#ffffff",
        fillOpacity: 0.1,
        lineJoin: "round",
      }).addTo(map);
    }
    const frame = () => map.fitBounds(L.latLngBounds(planCorners(placement, drawn.size)), { padding: [28, 28] });
    frame();
    // Keep the whole plan in the picture when the window changes size.
    const watch = new ResizeObserver(() => {
      map.invalidateSize();
      frame();
    });
    watch.observe(box.current);
    return () => {
      watch.disconnect();
      map.remove();
    };
  }, []);

  return (
    <div ref={box} className="size-full !bg-[#141414] [&_.leaflet-control-attribution]:text-[0.625rem]" aria-hidden />
  );
}
