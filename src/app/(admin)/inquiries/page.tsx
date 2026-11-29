// Inquiries: every client an agent is talking to, who's due a follow-up, and who's lost.
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { PageTitle } from "@/components/app/page-header";
import { PeopleSkeleton } from "@/components/people/people-skeleton";
import { todayInManila } from "@/lib/dates";
import { isOpen } from "@/lib/inquiries";
import { getActiveAgents, getInquiries, getLotOptions } from "@/lib/queries/inquiries";
import { getAuditEvents } from "@/lib/queries/people";
import { requirePermission } from "@/lib/session";
import { InquiriesWorkspace } from "./inquiries-workspace";

export const metadata: Metadata = { title: "Inquiries | Parcela" };

export default function InquiriesPage({ searchParams }: PageProps<"/inquiries">) {
  return (
    <Suspense fallback={<PeopleSkeleton />}>
      <Inquiries searchParams={searchParams} />
    </Suspense>
  );
}

async function Inquiries({ searchParams }: Pick<PageProps<"/inquiries">, "searchParams">) {
  await connection();
  await requirePermission({ inquiry: ["view"], agent: ["manage"] });
  const [rows, lots, agents, params] = await Promise.all([getInquiries(), getLotOptions(), getActiveAgents(), searchParams]);
  const events = await getAuditEvents(
    "inquiry",
    rows.map((r) => r.id),
  );
  const today = todayInManila();
  const open = rows.filter((r) => isOpen(r.status));
  const due = open.filter((r) => r.followUpOn && r.followUpOn <= today).length;

  return (
    <div className="dash-enter">
      <PageTitle eyebrow="Sales" title="Inquiries">
        {open.length} open · {due} due for a follow-up today or earlier
      </PageTitle>
      <InquiriesWorkspace
        inquiries={rows}
        events={events}
        lots={lots}
        agents={agents}
        today={today}
        initialShow={params.show === "due" ? "DUE" : "OPEN"}
        initialOpen={typeof params.open === "string" && rows.some((r) => r.id === params.open) ? params.open : undefined}
      />
    </div>
  );
}
