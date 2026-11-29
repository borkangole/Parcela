// Contracts: every reservation and sale, what's been paid, and what's due next.
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { PageTitle } from "@/components/app/page-header";
import { PeopleSkeleton } from "@/components/people/people-skeleton";
import { todayInManila } from "@/lib/dates";
import { getCurrentProject } from "@/lib/project";
import { getContracts } from "@/lib/queries/contracts";
import { requirePermission } from "@/lib/session";
import { ContractsWorkspace } from "./contracts-workspace";

export const metadata: Metadata = { title: "Contracts | Parcela" };

export default function ContractsPage() {
  return (
    <Suspense fallback={<PeopleSkeleton />}>
      <Contracts />
    </Suspense>
  );
}

async function Contracts() {
  await connection();
  await requirePermission({ contract: ["view"], agent: ["manage"] });
  const project = await getCurrentProject();
  const rows = await getContracts({ projectId: project?.id });
  const open = rows.filter((r) => r.status !== "CANCELLED");
  const reserved = open.filter((r) => r.status === "RESERVED").length;

  return (
    <div className="dash-enter">
      <PageTitle eyebrow={`Sales · ${project?.name ?? ""}`} title="Contracts">
        {open.length} open · {reserved} {reserved === 1 ? "reservation" : "reservations"} waiting on a down payment
      </PageTitle>
      <ContractsWorkspace contracts={rows} today={todayInManila()} />
    </div>
  );
}
