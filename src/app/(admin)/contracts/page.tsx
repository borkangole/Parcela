// Contracts: every reservation and sale, what's been paid, and what's due next.
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { PageTitle } from "@/components/app/page-header";
import { PeopleSkeleton } from "@/components/people/people-skeleton";
import { todayInManila } from "@/lib/dates";
import { getContracts } from "@/lib/queries/contracts";
import { getPendingReports } from "@/lib/queries/reservations";
import { requirePermission } from "@/lib/session";
import { getShownProjectIds } from "@/lib/project";
import { ContractsWorkspace, type Show } from "./contracts-workspace";
import { ReportedReservations } from "./reported-reservations";

export const metadata: Metadata = { title: "Contracts | Parcela" };

export default function ContractsPage({ searchParams }: PageProps<"/contracts">) {
  return (
    <Suspense fallback={<PeopleSkeleton />}>
      <Contracts searchParams={searchParams} />
    </Suspense>
  );
}

async function Contracts({ searchParams }: Pick<PageProps<"/contracts">, "searchParams">) {
  await connection();
  // The dashboard links here with ?show=behind or ?show=notices.
  const sp = await searchParams;
  const asked = sp.show;
  // After a contract is deleted, its page sends the office here with what happened.
  const deleted = typeof sp.deleted === "string" ? sp.deleted.slice(0, 300) : null;
  const initialShow: Show = asked === "behind" ? "BEHIND" : asked === "notices" ? "NOTICES" : "OPEN";
  await requirePermission({ contract: ["view"], agent: ["manage"] });
  const ids = await getShownProjectIds();
  const [rows, reports] = await Promise.all([getContracts({ projectIds: ids }), getPendingReports(ids)]);
  const open = rows.filter((r) => r.status !== "CANCELLED");
  const reserved = open.filter((r) => r.status === "RESERVED").length;

  return (
    <div className="dash-enter">
      <PageTitle eyebrow="Sales" title="Contracts">
        {open.length} open · {reserved} {reserved === 1 ? "reservation" : "reservations"} waiting on the first down payment
      </PageTitle>
      {deleted ? (
        <p role="status" className="mb-4 rounded-md border border-border/80 bg-card px-4 py-3 text-[0.875rem] text-ink">
          {deleted}
        </p>
      ) : null}
      <ReportedReservations rows={reports} />
      <ContractsWorkspace contracts={rows} today={todayInManila()} initialShow={initialShow} />
    </div>
  );
}
