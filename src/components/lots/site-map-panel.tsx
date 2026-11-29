"use client";

// The Site map panel: the surveyor's plan, or the same lots on satellite imagery.
// Small and read-only on the dashboard; large and clickable on the Lots page, where it opens
// on satellite with every subdivision in view.
import { ArrowUpRight, Map as MapIcon, Satellite } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useMemo, useState } from "react";
import { planFor } from "@/data/projects";
import type { Placement } from "@/lib/geo";
import { cn } from "@/lib/utils";
import { type Lot, type MapSelection, type MapSite, SiteMap } from "./site-map";

// Leaflet needs the browser, and only people who open Satellite should download it.
const SatelliteMap = dynamic(() => import("./satellite-map").then((m) => m.SatelliteMap), {
  ssr: false,
  loading: () => <div className="h-[20rem] animate-pulse rounded-md bg-muted" />,
});

export type View = "plan" | "satellite";

export function SiteMapPanel({
  lots,
  placement,
  project,
  size = "compact",
  aside,
  sites,
  onSite,
  defaultView = "plan",
  overview = true,
  ...selection
}: {
  lots: Lot[];
  placement: Placement;
  /** The project's slug: which plan to draw. */
  project: string;
  size?: "compact" | "large";
  /** What sits at the right of the header. Defaults to a link to the Lots page. */
  aside?: React.ReactNode;
  /** Every subdivision, to show them all on satellite. Without it, only this project. */
  sites?: MapSite[];
  /** Called when someone picks another subdivision on the satellite map. */
  onSite?: (slug: string, lot?: string) => void;
  defaultView?: View;
  /** With every subdivision drawn, open on all of them (rather than this project). */
  overview?: boolean;
} & MapSelection) {
  const [view, setView] = useState<View>(defaultView);
  const plan = planFor(project);
  // On satellite, this project's lots come from `lots` (they're the freshest); the others from `sites`.
  const shown = useMemo((): MapSite[] => {
    if (!plan) return [];
    const here = { slug: plan.slug, name: sites?.find((s) => s.slug === plan.slug)?.name ?? plan.name, placement, lots };
    return sites?.length ? sites.map((s) => (s.slug === plan.slug ? here : s)) : [here];
  }, [plan, sites, placement, lots]);
  if (!plan) return null;

  return (
    <section className="min-w-0 rounded-lg border border-border/80 bg-card p-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-4">
          <h2 className="text-[0.875rem] font-semibold text-ink">Site map</h2>
          <div
            role="group"
            aria-label="Map view"
            className="inline-flex rounded-md border border-border/80 bg-muted/50 p-0.5"
          >
            <ViewButton active={view === "plan"} onClick={() => setView("plan")} icon={<MapIcon />}>
              Plan
            </ViewButton>
            <ViewButton active={view === "satellite"} onClick={() => setView("satellite")} icon={<Satellite />}>
              Satellite
            </ViewButton>
          </div>
        </div>
        {aside ?? (
          <Link
            href="/lots"
            className="group/link flex items-center gap-1 rounded-sm text-[0.8125rem] text-grey transition-colors outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-ring"
          >
            Lots
            <ArrowUpRight className="size-3.5 transition-transform duration-200 group-hover/link:translate-x-0.5 group-hover/link:-translate-y-0.5" />
          </Link>
        )}
      </div>

      {view === "plan" ? (
        <SiteMap key={plan.slug} plan={plan} lots={lots} size={size} {...selection} />
      ) : (
        // Keyed by the sites drawn: with one site, switching projects starts a fresh map on the
        // new one; with all of them, the same map stays and flies to the new project.
        <SatelliteMap
          key={shown.map((s) => s.slug).join()}
          sites={shown}
          current={plan.slug}
          overview={overview && shown.length > 1}
          onSite={onSite}
          size={size}
          {...selection}
        />
      )}
    </section>
  );
}

function ViewButton({
  active,
  onClick,
  icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "flex h-6 items-center gap-1.5 rounded-[5px] px-2 text-[0.75rem] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5",
        active ? "bg-card text-ink shadow-xs" : "text-grey hover:text-ink",
      )}
    >
      {icon}
      {children}
    </button>
  );
}
