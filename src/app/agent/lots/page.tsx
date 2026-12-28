// The site map of the agent's subdivisions, large and first, then the available lots grouped by
// block. Tapping a lot shows it; an available one can get an inquiry (or a reported reservation, where allowed).
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { getShownProjects } from "@/lib/project";
import { getLotsPage } from "@/lib/queries/lots";
import { requirePermission } from "@/lib/session";
import { type AgentLot, AgentLotMap } from "./agent-lot-map";

export const metadata: Metadata = { title: "Available lots | Parcela" };

export default function AgentLots() {
  return (
    <Suspense fallback={<LotsSkeleton />}>
      <AvailableLots />
    </Suspense>
  );
}

async function AvailableLots() {
  await connection();
  await requirePermission({ lot: ["view"] });
  const shown = await getShownProjects();
  const data = await getLotsPage(shown);
  const reportSites = new Set(shown.filter((p) => p.agentsReport).map((p) => p.slug));
  const sites = data?.sites ?? [];
  const available = (data?.lots ?? []).filter((l) => l.status === "AVAILABLE");

  const lots: AgentLot[] = (data?.lots ?? []).map((l) => ({
    code: l.code,
    status: l.status,
    block: l.block,
    area: l.area,
    totalPrice: l.totalPrice,
    site: l.site,
    siteName: l.siteName,
    canReport: reportSites.has(l.site),
  }));
  const count = (s: string) => lots.filter((l) => l.status === s).length;

  return (
    <div className="dash-enter space-y-8">
      <div>
        <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase">
          {sites.map((s) => s.name).join(" · ")}
        </p>
        <h1 className="mt-2 text-[1.75rem] leading-tight font-semibold tracking-[-0.02em] text-ink">
          {available.length} lots available
        </h1>
        <p className="mt-1 text-[0.875rem] text-grey">
          {count("RESERVED")} reserved · {count("SOLD")} sold · updated live
        </p>
        <p className="mt-3 text-[0.875rem] text-ink">
          <span className="font-semibold">White lots are open to sell.</span> Grey ones are on hold, black ones are
          reserved, red ones are sold. A <span className="font-medium text-[#2563eb]">blue outline</span> is a corner
          lot, an <span className="font-medium text-[#d97706]">orange outline</span> a prime lot (on two roads or the
          main road).
        </p>
        <p className="mt-1 text-[0.875rem] text-ink">
          {reportSites.size ? "Tap a lot to log an inquiry or report a reservation." : "Tap a lot to log an inquiry for it."}{" "}
          The open lots are also listed under the map.
        </p>
      </div>

      {sites.length ? (
        // The office's notes on lots stay in the office.
        <AgentLotMap sites={sites.map((s) => ({ ...s, lots: s.lots.map((l) => ({ ...l, notes: null })) }))} lots={lots} />
      ) : null}

      {available.length === 0 ? (
        <p className="rounded-md bg-muted/60 px-4 py-8 text-center text-[0.875rem] text-grey">
          No lots are available right now.
        </p>
      ) : null}
    </div>
  );
}

function LotsSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-3 w-20" />
      <Skeleton className="h-8 w-52" />
      <div className="grid grid-cols-2 gap-2 pt-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-16 rounded-md" />
        ))}
      </div>
    </div>
  );
}
