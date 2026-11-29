"use client";

// The Lots page body: the big map, the filters, the table, and the lot that's open.
// Filters fade the lots they hide on the map, so the map and the table always agree.
import { ChevronRight, Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { switchProject } from "@/actions/project";
import { type LotStatus, STATUS_LABEL, StatusSwatch } from "@/components/lots/lot-status";
import { Chip, Chips } from "@/components/app/chips";
import type { MapSite } from "@/components/lots/site-map";
import { SiteMapPanel } from "@/components/lots/site-map-panel";
import { Input } from "@/components/ui/input";
import { planFor, shortLotCode } from "@/data/projects";
import { formatNumber, formatPrice } from "@/lib/format";
import type { Placement } from "@/lib/geo";
import type { LotEvent, LotRow } from "@/lib/queries/lots";
import { cn } from "@/lib/utils";
import { LotSheet } from "./lot-sheet";

const STATUSES: LotStatus[] = ["AVAILABLE", "RESERVED", "SOLD", "UNAVAILABLE"];
type StatusFilter = "ALL" | LotStatus;

export function LotsWorkspace({
  lots,
  events,
  placement,
  project,
  sites,
  initialLot,
  canManage,
}: {
  lots: LotRow[];
  events: LotEvent[];
  placement: Placement;
  project: string;
  /** Every subdivision, for the satellite map. */
  sites: MapSite[];
  initialLot: string | null;
  canManage: boolean;
}) {
  const [status, setStatus] = useState<StatusFilter>("ALL");
  const [block, setBlock] = useState<string>("ALL");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(initialLot);
  const router = useRouter();
  const [switching, startSwitch] = useTransition();

  // Another project (from the map or the sidebar): its blocks differ, so start its filters fresh.
  const [filtersFor, setFiltersFor] = useState(project);
  if (filtersFor !== project) {
    setFiltersFor(project);
    setBlock("ALL");
    setQuery("");
  }

  const blocks = planFor(project)?.blocks ?? [];
  const q = shortLotCode(query.trim().toUpperCase());
  const shown = useMemo(
    () =>
      lots.filter(
        (l) =>
          (status === "ALL" || l.status === status) &&
          (block === "ALL" || l.block === block) &&
          (!q || shortLotCode(l.code).toUpperCase().startsWith(q)),
      ),
    [lots, status, block, q],
  );
  const filtering = status !== "ALL" || block !== "ALL" || q !== "";
  const dimmed = useMemo(
    () => (filtering ? new Set(lots.filter((l) => !shown.includes(l)).map((l) => l.code)) : undefined),
    [filtering, lots, shown],
  );

  const counts = useMemo(() => {
    const c: Record<LotStatus, number> = { AVAILABLE: 0, RESERVED: 0, SOLD: 0, UNAVAILABLE: 0 };
    for (const l of lots) c[l.status]++;
    return c;
  }, [lots]);
  const priced = lots.filter((l) => l.totalPrice !== null).length;

  // Keep the address bar in step, so an open lot can be bookmarked or shared.
  function openLot(code: string | null) {
    setOpen(code);
    const url = code ? `?lot=${shortLotCode(code)}` : window.location.pathname;
    window.history.replaceState(null, "", url);
  }

  // A site picked on the satellite map becomes the current project; a lot clicked there opens.
  function pickSite(slug: string, lot?: string) {
    startSwitch(async () => {
      const done = await switchProject(slug);
      if (!done.ok) return;
      openLot(lot ?? null);
      router.refresh();
    });
  }

  function clearFilters() {
    setStatus("ALL");
    setBlock("ALL");
    setQuery("");
  }

  const openRow = lots.find((l) => l.code === open) ?? null;

  return (
    <div className="space-y-6">
      <SiteMapPanel
        size="large"
        lots={lots}
        placement={placement}
        project={project}
        selected={open}
        onSelect={openLot}
        dimmed={dimmed}
        sites={sites}
        onSite={pickSite}
        defaultView="satellite"
        overview={!initialLot}
        aside={
          <span className="text-[0.8125rem] text-grey" aria-live="polite">
            {switching ? "Switching project…" : "Click a lot to open it"}
          </span>
        }
      />

      <section className="min-w-0 rounded-lg border border-border/80 bg-card">
        {/* Filters */}
        <div className="flex flex-col gap-4 border-b border-border/80 p-6 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <Chips label="Status">
              <Chip active={status === "ALL"} onClick={() => setStatus("ALL")} count={lots.length}>
                All
              </Chip>
              {STATUSES.map((s) => (
                <Chip key={s} active={status === s} onClick={() => setStatus(s)} count={counts[s]}>
                  <StatusSwatch status={s} className={status === s ? "ring-1 ring-white/70" : undefined} />
                  {STATUS_LABEL[s]}
                </Chip>
              ))}
            </Chips>
            <Chips label="Block">
              <Chip active={block === "ALL"} onClick={() => setBlock("ALL")}>
                All blocks
              </Chip>
              {blocks.map((b) => (
                <Chip key={b.name} active={block === b.name} onClick={() => setBlock(b.name)}>
                  {b.name}
                </Chip>
              ))}
            </Chips>
          </div>
          <div className="relative w-full xl:w-56">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-grey" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Find a lot, e.g. ${shortLotCode(blocks[0]?.lots[0]?.code ?? "")}`}
              aria-label="Find a lot by its code"
              className="h-9 pl-8"
            />
          </div>
        </div>

        {priced === 0 ? (
          <p className="border-b border-border/80 bg-muted/40 px-6 py-3 text-[0.8125rem] text-grey">
            No prices yet. {canManage ? "Open a lot to set its price, per square metre or as a total." : ""}
          </p>
        ) : null}

        {/* Table */}
        {shown.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-[0.875rem] text-ink">No lots match these filters.</p>
            <button
              type="button"
              onClick={clearFilters}
              className="mt-2 text-[0.8125rem] text-grey underline-offset-4 hover:text-ink hover:underline"
            >
              Show all lots
            </button>
          </div>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[44rem] text-[0.875rem]">
              <thead>
                <tr className="border-b border-border/80 text-left font-mono text-[0.6875rem] tracking-[0.14em] text-grey uppercase">
                  <th className="py-3 pr-3 pl-6 font-normal">Lot</th>
                  <th className="px-3 py-3 font-normal">Block</th>
                  <th className="px-3 py-3 text-right font-normal">Area</th>
                  <th className="px-3 py-3 text-right font-normal">Per sq.m.</th>
                  <th className="px-3 py-3 text-right font-normal">Price</th>
                  <th className="px-3 py-3 font-normal">Status</th>
                  <th className="py-3 pr-6 pl-3">
                    <span className="sr-only">Open</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {shown.map((l) => (
                  <tr
                    key={l.code}
                    onClick={() => openLot(l.code)}
                    className={cn(
                      "group cursor-pointer transition-colors hover:bg-muted/50",
                      open === l.code && "bg-muted/70",
                    )}
                  >
                    <td className="py-3 pr-3 pl-6">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openLot(l.code);
                        }}
                        className="rounded-sm font-medium text-ink tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {l.code}
                      </button>
                      {l.notes ? <p className="mt-0.5 max-w-[22rem] truncate text-[0.75rem] text-grey">{l.notes}</p> : null}
                    </td>
                    <td className="px-3 py-3 text-grey">{l.block}</td>
                    <td className="px-3 py-3 text-right text-ink tabular-nums">
                      {formatNumber(l.area)} <span className="text-grey">sq.m.</span>
                    </td>
                    <td className="px-3 py-3 text-right text-ink tabular-nums">
                      {l.pricePerSqm ? formatPrice(l.pricePerSqm) : <span className="text-silver">—</span>}
                    </td>
                    <td className="px-3 py-3 text-right font-medium text-ink tabular-nums">
                      {l.totalPrice ? formatPrice(l.totalPrice) : <span className="font-normal text-silver">—</span>}
                    </td>
                    <td className="px-3 py-3">
                      <span className="flex items-center gap-2 text-ink">
                        <StatusSwatch status={l.status} />
                        {STATUS_LABEL[l.status]}
                      </span>
                    </td>
                    <td className="py-3 pr-6 pl-3 text-right">
                      <ChevronRight className="ml-auto size-4 text-silver transition-transform group-hover:translate-x-0.5 group-hover:text-ink" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {filtering && shown.length > 0 ? (
          <div className="flex items-center justify-between border-t border-border/80 px-6 py-3 text-[0.8125rem] text-grey">
            <span>
              Showing {shown.length} of {lots.length} lots
            </span>
            <button type="button" onClick={clearFilters} className="flex items-center gap-1 hover:text-ink">
              <X className="size-3.5" />
              Clear filters
            </button>
          </div>
        ) : null}
      </section>

      <LotSheet
        lot={openRow}
        events={openRow ? events.filter((e) => e.lotId === openRow.id) : []}
        canManage={canManage}
        onClose={() => openLot(null)}
      />
    </div>
  );
}
