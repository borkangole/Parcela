// Lets a phone add Parcela to its home screen and open it like an app: its own icon,
// no browser bars. "/" sends admins to the dashboard and agents to their phone view.
import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Parcela · AAAC Corporation",
    short_name: "Parcela",
    description: "Lots, contracts and payments for AAAC Corporation's subdivisions.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
