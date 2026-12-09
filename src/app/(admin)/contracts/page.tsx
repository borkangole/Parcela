// Contracts: every reservation and sale, what's been paid, and what's due next.
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { PageTitle } from "@/components/app/page-header";
import { PeopleSkeleton } from "@/components/people/people-skeleton";
import { todayInManila } from "@/lib/dates";
import { getContracts } from "@/lib/queries/contracts";
import { requirePermission } from "@/lib/session";
import { getShownProjectIds } from "@/lib/project";
import { ContractsWorkspace, type Show } from "./contracts-workspace";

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
  // The dashboard links here with ?show=behind.
  const initialShow: Show = (await searchParams).show === "behind" ? "BEHIND" : "OPEN";
  await requirePermission({ contract: ["view"], agent: ["manage"] });
  const rows = await getContracts({ projectIds: await getShownProjectIds() });
  const open = rows.filter((r) => r.status !== "CANCELLED");
  const reserved = open.filter((r) => r.status === "RESERVED").length;

  return (
    <div className="dash-enter">
      <PageTitle eyebrow="Sales" title="Contracts">
        {open.length} open · {reserved} {reserved === 1 ? "reservation" : "reservations"} waiting on the first down payment
      </PageTitle>
      <ContractsWorkspace contracts={rows} today={todayInManila()} initialShow={initialShow} />
    </div>
  );
}
