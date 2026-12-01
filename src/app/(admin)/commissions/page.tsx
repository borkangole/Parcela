// Commissions: what each agent has earned from their sales, and paying it out.
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { PageTitle } from "@/components/app/page-header";
import { PeopleSkeleton } from "@/components/people/people-skeleton";
import { backfillCommissions } from "@/lib/commission-sync";
import { todayInManila } from "@/lib/dates";
import { formatPesoExact } from "@/lib/format";
import { can } from "@/lib/permissions";
import { getCommissionRule, getCommissions } from "@/lib/queries/commissions";
import { requirePermission } from "@/lib/session";
import { getShownProjectIds } from "@/lib/project";
import { CommissionsWorkspace } from "./commissions-workspace";

export const metadata: Metadata = { title: "Commissions | Parcela" };

export default function CommissionsPage() {
  return (
    <Suspense fallback={<PeopleSkeleton />}>
      <Commissions />
    </Suspense>
  );
}

async function Commissions() {
  await connection();
  const user = await requirePermission({ commission: ["view"], agent: ["manage"] });
  await backfillCommissions(); // older sales, from before commissions were tracked
  const projectIds = await getShownProjectIds();
  const [rows, rule] = await Promise.all([getCommissions({ projectIds }), getCommissionRule()]);
  const ready = rows.filter((r) => r.status === "ELIGIBLE");
  const owed = ready.reduce((s, r) => s + r.amount, 0);
  const agents = new Set(ready.map((r) => r.agentId)).size;

  return (
    <div className="dash-enter">
      <PageTitle eyebrow="Money" title="Commissions">
        {ready.length === 0
          ? "No commission is waiting to be paid."
          : `${formatPesoExact(owed / 100)} is ready to pay to ${agents} ${agents === 1 ? "agent" : "agents"}.`}
      </PageTitle>
      <CommissionsWorkspace
        rows={rows}
        rule={rule}
        today={todayInManila()}
        canPay={can(user.role, { commission: ["manage"] })}
        canEditRule={can(user.role, { settings: ["manage"] })}
      />
    </div>
  );
}
