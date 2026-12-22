"use client";

// Pick a lot by tapping it on the site plan, beside the lot dropdown of a form. One subdivision
// at a time, so the plan is big enough to tap on a phone. Lots that can't be picked (taken ones,
// for agents) only say what they are.
import { Map as MapIcon } from "lucide-react";
import { useState } from "react";
import { STATUS_LABEL } from "@/components/lots/lot-status";
import { SiteMap } from "@/components/lots/site-map";
import { overviewPlan, shortLotCode } from "@/data/projects";
import type { LotOption } from "@/lib/queries/inquiries";
import { cn } from "@/lib/utils";

export function LotMapPicker({
  lots,
  value,
  onPick,
  canPick,
}: {
  lots: LotOption[];
  /** The picked lot's id, or "". */
  value: string;
  onPick: (lotId: string) => void;
  canPick: (lot: LotOption) => boolean;
}) {
  const sites = [...new Map(lots.map((l) => [l.site, l.project])).entries()].map(([slug, name]) => ({ slug, name }));
  const picked = lots.find((l) => l.id === value);
  const [site, setSite] = useState(picked?.site ?? sites[0]?.slug ?? "");
  const [note, setNote] = useState<string | null>(null);
  if (!sites.length) return null;

  const here = lots.filter((l) => l.site === site);
  const free = (slug: string) => lots.filter((l) => l.site === slug && l.status === "AVAILABLE").length;

  return (
    <div className="space-y-3 rounded-lg border border-border/80 bg-card p-3">
      {sites.length > 1 ? (
        <div role="group" aria-label="Subdivision" className="flex gap-2 overflow-x-auto">
          {sites.map((s) => (
            <button
              key={s.slug}
              type="button"
              aria-pressed={site === s.slug}
              onClick={() => {
                setSite(s.slug);
                setNote(null);
              }}
              className={cn(
                "shrink-0 rounded-full border px-3 py-1 text-[0.8125rem] font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                site === s.slug ? "border-ink bg-ink text-white" : "border-border bg-card text-ink hover:border-silver",
              )}
            >
              {s.name} <span className={site === s.slug ? "text-white/70" : "text-grey"}>{free(s.slug)}</span>
            </button>
          ))}
        </div>
      ) : null}

      <SiteMap
        key={site}
        plan={overviewPlan([site])}
        lots={here.map((l) => ({ code: l.code, status: l.status, area: l.area, block: l.block, notes: null }))}
        selected={picked?.code ?? null}
        onSelect={(code) => {
          const lot = here.find((l) => l.code === code);
          if (!lot) return;
          if (!canPick(lot)) return setNote(`Lot ${shortLotCode(lot.code)} is ${STATUS_LABEL[lot.status].toLowerCase()}. Pick a white lot.`);
          setNote(null);
          onPick(lot.id);
        }}
      />

      <p role="status" className={cn("text-[0.8125rem]", note ? "text-cherry" : "text-grey")}>
        {note ?? (picked ? `Picked Lot ${shortLotCode(picked.code)}.` : "Tap a white lot to pick it.")}
      </p>
    </div>
  );
}

/** A "Pick it on the map" link under a lot dropdown, opening the map picker below it. */
export function LotMapToggle({
  defaultOpen,
  ...picker
}: { defaultOpen: boolean } & React.ComponentProps<typeof LotMapPicker>) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 rounded-sm text-[0.8125rem] font-medium text-ink underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5"
      >
        <MapIcon />
        {open ? "Hide the map" : "Pick it on the map"}
      </button>
      {open ? <LotMapPicker {...picker} /> : null}
    </>
  );
}
