// Payments: money received, checked before it counts, and the accounts that are behind.
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { PageTitle } from "@/components/app/page-header";
import { PeopleSkeleton } from "@/components/people/people-skeleton";
import { todayInManila } from "@/lib/dates";
import { can } from "@/lib/permissions";
import { getCurrentProject } from "@/lib/project";
import { getContracts, getPayments, suggestReceiptNo } from "@/lib/queries/contracts";
import { requirePermission } from "@/lib/session";
import { PaymentsWorkspace } from "./payments-workspace";

export const metadata: Metadata = { title: "Payments | Parcela" };

export default function PaymentsPage() {
  return (
    <Suspense fallback={<PeopleSkeleton />}>
      <Payments />
    </Suspense>
  );
}

async function Payments() {
  await connection();
  const user = await requirePermission({ payment: ["view"], agent: ["manage"] });
  const project = await getCurrentProject();
  const [payments, contracts, suggestedReceipt] = await Promise.all([
    getPayments({ projectId: project?.id }),
    getContracts({ projectId: project?.id }),
    suggestReceiptNo(),
  ]);
  const today = todayInManila();
  const waiting = payments.filter((p) => p.status === "PENDING");

  return (
    <div className="dash-enter">
      <PageTitle eyebrow={`Money · ${project?.name ?? ""}`} title="Payments">
        {waiting.length === 0
          ? "Nothing waiting to be verified."
          : `${waiting.length} ${waiting.length === 1 ? "payment is" : "payments are"} waiting to be verified.`}
      </PageTitle>
      <PaymentsWorkspace
        payments={payments}
        contracts={contracts}
        today={today}
        suggestedReceipt={suggestedReceipt}
        meId={user.id}
        canRecord={can(user.role, { payment: ["record"] })}
        canVerify={can(user.role, { payment: ["verify"] })}
        canVoid={can(user.role, { payment: ["void"] })}
      />
    </div>
  );
}
