// Buyers: everyone who has reserved or bought a lot, their contact details and contracts.
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { PageTitle } from "@/components/app/page-header";
import { PeopleSkeleton } from "@/components/people/people-skeleton";
import { getBuyers } from "@/lib/queries/contracts";
import { getAuditEvents } from "@/lib/queries/people";
import { requirePermission } from "@/lib/session";
import { BuyersWorkspace } from "./buyers-workspace";

export const metadata: Metadata = { title: "Buyers | Parcela" };

export default function BuyersPage() {
  return (
    <Suspense fallback={<PeopleSkeleton />}>
      <Buyers />
    </Suspense>
  );
}

async function Buyers() {
  await connection();
  await requirePermission({ buyer: ["view"], agent: ["manage"] });
  const buyers = await getBuyers();
  const events = await getAuditEvents(
    "buyer",
    buyers.map((b) => b.id),
  );
  return (
    <div className="dash-enter">
      <PageTitle eyebrow="Sales" title="Buyers">
        {buyers.length === 0 ? "No buyers yet." : `${buyers.length} ${buyers.length === 1 ? "buyer" : "buyers"}`} · added
        when a lot is reserved
      </PageTitle>
      <BuyersWorkspace buyers={buyers} events={events} />
    </div>
  );
}
