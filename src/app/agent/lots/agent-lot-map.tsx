"use client";

// The agent's lots: the site map first and large, then the available lots by block. Tapping a
// lot (on the map or in the list) shows what it is. An available one offers the two things an
// agent does with it: log an inquiry, or report a reservation (which holds it at once). A taken
// lot only says it's taken, so nobody offers it by mistake.
import { CalendarClock, MessageSquarePlus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import type { MapSite } from "@/components/lots/site-map";
import { AllSitesMapPanel } from "@/components/lots/site-map-panel";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { lotCategory, shortLotCode } from "@/data/projects";
import { CATEGORY_COLOR, CATEGORY_NAME, CategorySwatch, type LotStatus } from "@/components/lots/lot-status";
import { formatNumber, formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";

/** What an agent may see about a lot: no buyers, contracts or office notes. */
export type AgentLot = {
  code: string;
  status: LotStatus;
  block: string | null;
  area: number;
  totalPrice: string | null;
  site: string;
  siteName: string;
  /** Agents may report a reservation here. Off: they add an inquiry and the office reserves. */
  canReport: boolean;
};

const TAKEN: Record<Exclude<LotStatus, "AVAILABLE">, { label: string; note: string; dot: string }> = {
  RESERVED: {
    label: "Reserved",
    note: "Someone has reserved it. It can't be offered.",
    dot: "bg-ink",
  },
  SOLD: {
    label: "Sold",
    note: "It's sold. It can't be offered.",
    dot: "bg-cherry",
  },
  UNAVAILABLE: {
    label: "On hold",
    note: "The office has it on hold. It can't be offered for now.",
    dot: "bg-silver",
  },
};

export function AgentLotMap({ sites, lots }: { sites: MapSite[]; lots: AgentLot[] }) {
  const [picked, setPicked] = useState<string | null>(null);
  // With two subdivisions, one at a time draws each plan big enough to tap on a phone.
  const [only, setOnly] = useState<string | null>(sites.length > 1 ? sites[0].slug : null);
  const shown = only ? sites.filter((s) => s.slug === only) : sites;
  const byCode = new Map(lots.map((l) => [l.code, l]));
  const lot = picked ? byCode.get(picked) : undefined;
  const available = lots.filter((l) => l.status === "AVAILABLE");
  const freeIn = (slug: string) => available.filter((l) => l.site === slug).length;

  return (
    <>
      {sites.length > 1 ? (
        <div role="group" aria-label="Subdivision" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {[
            ...sites.map((s) => ({
              slug: s.slug as string | null,
              name: s.name,
              free: freeIn(s.slug),
            })),
            {
              slug: null,
              name: "Both",
              free: available.length,
            },
          ].map((c) => (
            <button
              key={c.slug ?? "all"}
              type="button"
              aria-pressed={only === c.slug}
              onClick={() => setOnly(c.slug)}
              className={cn(
                "shrink-0 rounded-full border px-3 py-1.5 text-[0.8125rem] font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                only === c.slug ? "border-ink bg-ink text-white" : "border-border bg-card text-ink hover:border-silver",
              )}
            >
              {c.name} <span className={only === c.slug ? "text-white/70" : "text-grey"}>{c.free}</span>
            </button>
          ))}
        </div>
      ) : null}

      <AllSitesMapPanel
        sites={shown}
        size="large"
        aside={<span className="hidden text-[0.8125rem] text-grey sm:inline">Tap a lot to offer it</span>}
        selected={picked}
        onSelect={setPicked}
      />

      {/* The same lots as a list, for when the map is hard to tap. */}
      {shown.map((site) => {
        const mine = available.filter((l) => l.site === site.slug);
        if (!mine.length) return null;
        const blocks = new Map<string, AgentLot[]>();
        for (const l of mine) blocks.set(l.block ?? "Other", [...(blocks.get(l.block ?? "Other") ?? []), l]);
        return (
          <section key={site.slug} className="space-y-6">
            <h2 className="flex items-baseline justify-between border-b border-border/80 pb-2 text-[1.125rem] font-semibold text-ink">
              {site.name}
              <span className="text-[0.8125rem] font-normal text-grey">{mine.length} available</span>
            </h2>
            {[...blocks.entries()].map(([block, list]) => (
              <div key={block}>
                <h3 className="mb-3 flex items-baseline justify-between text-[0.875rem] font-semibold text-ink">
                  Block {block}
                  <span className="text-[0.8125rem] font-normal text-grey">{list.length} available</span>
                </h3>
                <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {list.map((l) => {
                    // Corner and prime lots carry their outline colour here too, with the word.
                    const kind = lotCategory(l.code);
                    return (
                      <li key={l.code}>
                        <button
                          type="button"
                          onClick={() => setPicked(l.code)}
                          style={kind ? { borderColor: CATEGORY_COLOR[kind] } : undefined}
                          className={cn(
                            "block w-full rounded-md border bg-card px-4 py-3 text-left transition-colors outline-none hover:border-silver focus-visible:ring-2 focus-visible:ring-ring active:bg-muted/60",
                            kind ? "border-2" : "border-border/80",
                          )}
                        >
                          <p className="flex items-center justify-between gap-2 text-[0.9375rem] font-semibold text-ink tabular-nums">
                            {shortLotCode(l.code)}
                            {kind ? (
                              <span className="flex items-center gap-1 text-[0.75rem] font-medium text-grey">
                                <CategorySwatch category={kind} />
                                {CATEGORY_NAME[kind]}
                              </span>
                            ) : null}
                          </p>
                          <p className="text-[0.8125rem] text-grey tabular-nums">{formatNumber(l.area)} sq.m.</p>
                          {l.totalPrice ? (
                            <p className="mt-1 text-[0.8125rem] font-medium text-ink tabular-nums">
                              {formatPrice(l.totalPrice)}
                            </p>
                          ) : null}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </section>
        );
      })}

      <Sheet open={Boolean(lot)} onOpenChange={(open) => !open && setPicked(null)}>
        <SheetContent
          side="bottom"
          overlayClassName="bg-black/10 supports-backdrop-filter:backdrop-blur-none"
          className="gap-0 rounded-t-2xl p-0"
        >
          {lot ? <LotCard lot={lot} onLeave={() => setPicked(null)} /> : null}
        </SheetContent>
      </Sheet>
    </>
  );
}

// onLeave closes the card as the agent goes to the form, so it isn't still open when they come back
// to this tab (the app keeps the tab as it was).
function LotCard({ lot, onLeave }: { lot: AgentLot; onLeave: () => void }) {
  const taken = lot.status === "AVAILABLE" ? null : TAKEN[lot.status];
  const free = !taken;
  const code = encodeURIComponent(lot.code);
  const kind = lotCategory(lot.code);
  return (
    <div className="mx-auto w-full max-w-xl space-y-5 px-6 pt-6 pb-8">
      <div>
        <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase">
          {lot.siteName}
          {lot.block ? ` · Block ${lot.block}` : ""}
        </p>
        <SheetTitle className="mt-1 text-[1.5rem] font-semibold tracking-[-0.02em] text-ink">
          Lot {shortLotCode(lot.code)}
        </SheetTitle>
        <SheetDescription className="mt-1 text-[0.875rem] text-grey tabular-nums">
          {formatNumber(lot.area)} sq.m.
          {lot.totalPrice ? ` · ${formatPrice(lot.totalPrice)}` : " · price not set yet"}
        </SheetDescription>
        {kind ? (
          <p className="mt-2 flex items-center gap-2 text-[0.875rem] font-medium text-ink">
            <CategorySwatch category={kind} />
            {CATEGORY_NAME[kind]} lot{kind === "prime" ? ": on two roads or the main road" : ": on a corner"}
          </p>
        ) : null}
      </div>

      <p
        className={cn(
          "flex items-center gap-2 rounded-md px-3 py-2 text-[0.875rem] font-medium",
          free ? "bg-emerald-50 text-emerald-800" : "bg-muted/70 text-ink",
        )}
      >
        <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", free ? "bg-emerald-600" : taken?.dot)} />
        {free ? "Available. You can offer it." : `${taken?.label}. ${taken?.note}`}
      </p>

      {free && !lot.canReport ? (
        <div className="space-y-2">
          <Button
            size="lg"
            className="h-12 w-full text-[0.9375rem]"
            nativeButton={false}
            render={<Link href={`/agent?lot=${code}`} onClick={onLeave} />}
          >
            <MessageSquarePlus />
            Add an inquiry
          </Button>
          <p className="text-[0.8125rem] text-grey">When the buyer pays the reservation, the office reserves the lot for you.</p>
        </div>
      ) : free ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <Button
            size="lg"
            className="h-12 text-[0.9375rem]"
            nativeButton={false}
            render={<Link href={`/agent?reserveLot=${code}`} onClick={onLeave} />}
          >
            <CalendarClock />
            Report a reservation
          </Button>
          <Button
            variant="outline"
            size="lg"
            className="h-12 text-[0.9375rem]"
            nativeButton={false}
            render={<Link href={`/agent?lot=${code}`} onClick={onLeave} />}
          >
            <MessageSquarePlus />
            Add an inquiry
          </Button>
        </div>
      ) : null}
    </div>
  );
}
