"use client";

// Loads the satellite picture in the browser only (Leaflet needs a window).
import dynamic from "next/dynamic";

export const SatelliteFrame = dynamic(() => import("./satellite"), {
  ssr: false,
  loading: () => <div className="size-full bg-[#141414]" />,
});
