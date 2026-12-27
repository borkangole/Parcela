"use client";

// The Site map panel: every subdivision on the surveyors' plans, or on satellite imagery.
// On the dashboard and, large and with the filters, on the Lots page.
import { ArrowUpRight, Map as MapIcon, Satellite } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { overviewPlan, overviewSites } from "@/data/projects";
import { cn } from "@/lib/utils";
import { type MapCaption, type MapSelection, type MapSite, SiteMap } from "./site-map";

// Leaflet needs the browser, and only people who open Satellite should download it.
const SatelliteMap = dynamic(() => import("./satellite-map").then((m) => m.SatelliteMap), {
  ssr: false,
  loading: () => <div className="h-[20rem] animate-pulse rounded-md bg-muted" />,
});

export type View = "plan" | "satellite";

/**
 * Every subdivision on one map: the plans drawn together (side by side, at the same scale,
 * both facing north), or all the sites on satellite. Clicking a lot calls onSelect; without
 * one (the dashboard), the lot opens on the Lots page.
 */
export function AllSitesMapPanel({
  sites,
  size = "large",
  aside,
  defaultView = "plan",
  focus,
  selected,
  onSelect,
  dimmed,
}: {
  sites: MapSite[];
  size?: "compact" | "large";
  /** What sits at the right of the header. */
  aside?: React.ReactNode;
  defaultView?: View;
  /** The subdivision the satellite view opens on; without one, it opens on all of them. */
  focus?: string | null;
} & MapSelection) {
  const [view, setView] = useState<View>(defaultView);
  const router = useRouter();
  const { plan, lots, captions } = useMemo(() => {
    const bySlug = new Map(sites.map((s) => [s.slug, s]));
    const slugs = sites.map((s) => s.slug);
    // One subdivision needs no names on the drawing; the page already says which it is.
    const placed = sites.length > 1 ? overviewSites(slugs) : [];
    const captions: MapCaption[] = placed.map(({ plan, place }) => {
      const site = bySlug.get(plan.slug);
      const all = site?.lots ?? [];
      const sold = all.filter((l) => l.status === "SOLD").length;
      const free = all.filter((l) => l.status === "AVAILABLE").length;
      return {
        at: place.caption,
        align: place.align,
        title: site?.name ?? plan.name,
        meta: `${all.length} lots · ${sold} sold · ${free} available`,
      };
    });
    return { plan: overviewPlan(slugs), lots: sites.flatMap((s) => s.lots), captions };
  }, [sites]);

  const select = onSelect ?? ((code: string) => router.push(`/lots?lot=${encodeURIComponent(code)}`));
  const selection = { selected, onSelect: select, dimmed };

  return (
    <PanelShell
      view={view}
      setView={setView}
      aside={aside ?? <span className="text-[0.8125rem] text-grey">Click a lot to open it</span>}
    >
      {view === "plan" ? (
        <SiteMap key={plan.slug} plan={plan} lots={lots} size={size} captions={captions} {...selection} />
      ) : (
        <SatelliteMap key={sites.map((s) => s.slug).join()} sites={sites} focus={focus} size={size} {...selection} />
      )}
    </PanelShell>
  );
}

/** The panel around a map: its title, the Plan / Satellite switch, and a link or note at the right. */
function PanelShell({
  view,
  setView,
  aside,
  children,
}: {
  view: View;
  setView: (v: View) => void;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="min-w-0 rounded-lg border border-border/80 bg-card p-4 sm:p-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-4">
          {/* On the agents' bigger pages the page heading says it already, and the switch needs the room. */}
          <h2 className="text-[0.875rem] font-semibold text-ink easy:sr-only">Site map</h2>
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

      {children}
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
        "easy:h-10 easy:px-3.5 easy:text-[0.875rem] easy:[&_svg]:size-4",
        active ? "bg-card text-ink shadow-xs" : "text-grey hover:text-ink",
      )}
    >
      {icon}
      {children}
    </button>
  );
}
