// The site map of the agent's subdivisions, then the available lots grouped by block. Tap an
// available lot (on the map or in the list) to start an inquiry for it.
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { formatNumber, formatPrice } from "@/lib/format";
import { shortLotCode } from "@/data/projects";
import { getShownProjects } from "@/lib/project";
import { getLotsPage } from "@/lib/queries/lots";
import { requirePermission } from "@/lib/session";
import { AgentLotMap } from "./agent-lot-map";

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
  const data = await getLotsPage(await getShownProjects());
  const sites = data?.sites ?? [];
  const available = (data?.lots ?? []).filter((l) => l.status === "AVAILABLE");

  return (
    <div className="dash-enter space-y-10">
      <div>
        <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase">
          {sites.map((s) => s.name).join(" · ")}
        </p>
        <h1 className="mt-2 text-[1.75rem] leading-tight font-semibold tracking-[-0.02em] text-ink">
          {available.length} lots available
        </h1>
        <p className="mt-1 text-[0.875rem] text-grey">Updated live. Tap a lot to log an inquiry for it.</p>
      </div>

      {/* The office's notes on lots stay in the office. */}
      {sites.length ? <AgentLotMap sites={sites.map((s) => ({ ...s, lots: s.lots.map((l) => ({ ...l, notes: null })) }))} /> : null}

      {/* Each subdivision, then its blocks. */}
      {sites.map((site) => {
        const mine = available.filter((l) => l.site === site.slug);
        if (!mine.length) return null;
        const blocks = new Map<string, typeof mine>();
        for (const lot of mine) {
          const key = lot.block ?? "Other";
          blocks.set(key, [...(blocks.get(key) ?? []), lot]);
        }
        return (
          <section key={site.slug} className="space-y-6">
            <h2 className="flex items-baseline justify-between border-b border-border/80 pb-2 text-[1.125rem] font-semibold text-ink">
              {site.name}
              <span className="text-[0.8125rem] font-normal text-grey">{mine.length} available</span>
            </h2>
            {[...blocks.entries()].map(([block, lots]) => (
              <div key={block}>
                <h3 className="mb-3 flex items-baseline justify-between text-[0.875rem] font-semibold text-ink">
                  Block {block}
                  <span className="text-[0.8125rem] font-normal text-grey">{lots.length} available</span>
                </h3>
                <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {lots.map((l) => (
                    <li key={l.code}>
                      <Link
                        href={`/agent?lot=${encodeURIComponent(l.code)}`}
                        className="block rounded-md border border-border/80 bg-card px-4 py-3 transition-colors hover:border-silver active:bg-muted/60"
                      >
                        <p className="text-[0.9375rem] font-semibold text-ink tabular-nums">{shortLotCode(l.code)}</p>
                        <p className="text-[0.8125rem] text-grey tabular-nums">{formatNumber(l.area)} sq.m.</p>
                        {l.totalPrice ? (
                          <p className="mt-1 text-[0.8125rem] font-medium text-ink tabular-nums">{formatPrice(l.totalPrice)}</p>
                        ) : null}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        );
      })}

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
