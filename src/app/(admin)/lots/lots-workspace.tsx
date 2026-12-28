"use client";

// The Lots page body: the big map, the filters, the table, and the lot that's open.
// Every subdivision at once. Filters fade the lots they hide on the map, so the map and the
// table always agree.
import { ChevronRight, Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import { CATEGORY_NAME, CategorySwatch, type LotStatus, STATUS_LABEL, StatusSwatch } from "@/components/lots/lot-status";
import { Chip, Chips } from "@/components/app/chips";
import type { MapSite } from "@/components/lots/site-map";
import { AllSitesMapPanel } from "@/components/lots/site-map-panel";
import { Input } from "@/components/ui/input";
import { lotCategory, planFor, shortLotCode } from "@/data/projects";
import { formatNumber, formatPrice } from "@/lib/format";
import type { LotEvent, LotRow } from "@/lib/queries/lots";
import { cn } from "@/lib/utils";
import { LotSheet } from "./lot-sheet";

const STATUSES: LotStatus[] = ["AVAILABLE", "RESERVED", "SOLD", "UNAVAILABLE"];
type StatusFilter = "ALL" | LotStatus;

export function LotsWorkspace({
  lots,
  events,
  sites,
  initialLot,
  canManage,
}: {
  lots: LotRow[];
  events: LotEvent[];
  /** Every subdivision with its lots, for the maps. */
  sites: MapSite[];
  initialLot: string | null;
  canManage: boolean;
}) {
  const [status, setStatus] = useState<StatusFilter>("ALL");
  const [site, setSite] = useState<string>("ALL");
  const [block, setBlock] = useState<string>("ALL");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(initialLot);

  // Blocks belong to one subdivision, so they're offered once one is picked.
  const blocks = site === "ALL" ? [] : (planFor(site)?.blocks ?? []);
  function pickSite(next: string) {
    setSite(next);
    setBlock("ALL");
  }

  const q = query.trim().toUpperCase();
  const shown = useMemo(
    () =>
      lots.filter(
        (l) =>
          (status === "ALL" || l.status === status) &&
          (site === "ALL" || l.site === site) &&
          (block === "ALL" || l.block === block) &&
          (!q || l.code.toUpperCase().startsWith(q) || shortLotCode(l.code).toUpperCase().startsWith(q)),
      ),
    [lots, status, site, block, q],
  );
  const filtering = status !== "ALL" || site !== "ALL" || block !== "ALL" || q !== "";
  const dimmed = useMemo(
    () => (filtering ? new Set(lots.filter((l) => !shown.includes(l)).map((l) => l.code)) : undefined),
    [filtering, lots, shown],
  );

  const counts = useMemo(() => {
    const c: Record<LotStatus, number> = { AVAILABLE: 0, RESERVED: 0, SOLD: 0, UNAVAILABLE: 0 };
    for (const l of lots) c[l.status]++;
    return c;
  }, [lots]);
  const perSite = useMemo(() => new Map(sites.map((s) => [s.slug, s.lots.length])), [sites]);
  const priced = lots.filter((l) => l.totalPrice !== null).length;

  // Keep the address bar in step, so an open lot can be bookmarked or shared.
  function openLot(code: string | null) {
    setOpen(code);
    const url = code ? `?lot=${encodeURIComponent(code)}` : window.location.pathname;
    window.history.replaceState(null, "", url);
  }

  function clearFilters() {
    setStatus("ALL");
    setSite("ALL");
    setBlock("ALL");
    setQuery("");
  }

  const openRow = lots.find((l) => l.code === open) ?? null;

  return (
    <div className="space-y-6">
      <AllSitesMapPanel
        size="large"
        sites={sites}
        selected={open}
        onSelect={openLot}
        dimmed={dimmed}
        defaultView="satellite"
        focus={initialLot ? (lots.find((l) => l.code === initialLot)?.site ?? null) : null}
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
            {sites.length > 1 ? (
              <Chips label="Subdivision">
                <Chip active={site === "ALL"} onClick={() => pickSite("ALL")}>
                  {sites.length === 2 ? "Both" : "All"}
                </Chip>
                {sites.map((s) => (
                  <Chip key={s.slug} active={site === s.slug} onClick={() => pickSite(s.slug)} count={perSite.get(s.slug)}>
                    {s.name}
                  </Chip>
                ))}
              </Chips>
            ) : null}
            {blocks.length ? (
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
            ) : null}
          </div>
          <div className="relative w-full xl:w-56">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-grey" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Find a lot, e.g. ${lots[0]?.code ?? ""}`}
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
            <table className="w-full text-[0.875rem] md:min-w-[52rem]">
              <thead>
                <tr className="border-b border-border/80 text-left font-mono text-[0.6875rem] tracking-[0.14em] text-grey uppercase">
                  <th className="py-3 pr-3 pl-6 font-normal">Lot</th>
                  {sites.length > 1 ? <th className="hidden px-3 py-3 font-normal md:table-cell">Subdivision</th> : null}
                  <th className="hidden px-3 py-3 font-normal md:table-cell">Block</th>
                  <th className="hidden px-3 py-3 text-right font-normal md:table-cell">Area</th>
                  <th className="hidden px-3 py-3 text-right font-normal md:table-cell">Per sq.m.</th>
                  <th className="py-3 pr-6 pl-3 text-right font-normal md:px-3">Price</th>
                  <th className="hidden px-3 py-3 font-normal md:table-cell">Status</th>
                  <th className="hidden py-3 pr-6 pl-3 md:table-cell">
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
                      {/* On a phone the size and place sit under the code */}
                      <p className="mt-0.5 text-[0.75rem] text-grey tabular-nums md:hidden">
                        {formatNumber(l.area)} sq.m. · Block {l.block}
                        {sites.length > 1 ? ` · ${l.siteName}` : ""}
                      </p>
                      {l.notes ? <p className="mt-0.5 max-w-[11rem] truncate text-[0.75rem] text-grey md:max-w-[22rem]">{l.notes}</p> : null}
                    </td>
                    {sites.length > 1 ? <td className="hidden px-3 py-3 whitespace-nowrap text-grey md:table-cell">{l.siteName}</td> : null}
                    <td className="hidden px-3 py-3 text-grey md:table-cell">{l.block}</td>
                    <td className="hidden px-3 py-3 text-right text-ink tabular-nums md:table-cell">
                      {formatNumber(l.area)} <span className="text-grey">sq.m.</span>
                    </td>
                    <td className="hidden px-3 py-3 text-right text-ink tabular-nums md:table-cell">
                      {l.pricePerSqm ? formatPrice(l.pricePerSqm) : <span className="text-silver">—</span>}
                      <LotKind code={l.code} />
                    </td>
                    <td className="py-3 pr-6 pl-3 text-right font-medium text-ink tabular-nums md:px-3">
                      {l.totalPrice ? formatPrice(l.totalPrice) : <span className="font-normal text-silver">—</span>}
                      <span className="mt-0.5 flex items-center justify-end gap-1.5 text-[0.75rem] font-normal text-grey md:hidden">
                        <StatusSwatch status={l.status} />
                        {STATUS_LABEL[l.status]}
                      </span>
                    </td>
                    <td className="hidden px-3 py-3 md:table-cell">
                      <span className="flex items-center gap-2 text-ink">
                        <StatusSwatch status={l.status} />
                        {STATUS_LABEL[l.status]}
                      </span>
                    </td>
                    <td className="hidden py-3 pr-6 pl-3 text-right md:table-cell">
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

/** "Corner" or "Prime" under a lot's rate, with its map outline colour; nothing for a regular lot. */
function LotKind({ code }: { code: string }) {
  const kind = lotCategory(code);
  if (!kind) return null;
  return (
    <span className="mt-0.5 flex items-center justify-end gap-1.5 text-[0.75rem] text-grey">
      <CategorySwatch category={kind} />
      {CATEGORY_NAME[kind]}
    </span>
  );
}
