"use client";

// The site map on the agent's phone, view-only: every lot in their subdivisions, coloured by
// status. Tapping an available lot starts an inquiry for it; taken lots only show their status.
import { useRouter } from "next/navigation";
import type { MapSite } from "@/components/lots/site-map";
import { AllSitesMapPanel } from "@/components/lots/site-map-panel";

export function AgentLotMap({ sites }: { sites: MapSite[] }) {
  const router = useRouter();
  const status = new Map(sites.flatMap((s) => s.lots.map((l) => [l.code, l.status] as const)));
  return (
    <AllSitesMapPanel
      sites={sites}
      size="compact"
      aside={<span className="text-[0.8125rem] text-grey">Tap an available (white) lot</span>}
      onSelect={(code) => {
        if (status.get(code) === "AVAILABLE") router.push(`/agent?lot=${encodeURIComponent(code)}`);
      }}
    />
  );
}
