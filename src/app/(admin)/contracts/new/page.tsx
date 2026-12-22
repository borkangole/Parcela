// Reserve a lot: a new contract. Start from a lot (/contracts/new?lot=E), from an inquiry
// (?inquiry=…), from a reservation an agent reported (?report=…), or from scratch.
import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { connection } from "next/server";
import { Suspense } from "react";
import { PageTitle } from "@/components/app/page-header";
import { PeopleSkeleton } from "@/components/people/people-skeleton";
import { db } from "@/db";
import { inquiries } from "@/db/schema";
import { todayInManila } from "@/lib/dates";
import { getActiveAgents } from "@/lib/queries/inquiries";
import { getBuyers } from "@/lib/queries/contracts";
import { matchesLotCode } from "@/data/projects";
import { getShownProjects } from "@/lib/project";
import { getLotsPage } from "@/lib/queries/lots";
import { getReport } from "@/lib/queries/reservations";
import { getContractDefaults } from "@/lib/queries/settings";
import { requirePermission } from "@/lib/session";
import { NewContractForm } from "./new-contract-form";

export const metadata: Metadata = { title: "Reserve a lot | Parcela" };

export default function NewContractPage({ searchParams }: PageProps<"/contracts/new">) {
  return (
    <Suspense fallback={<PeopleSkeleton />}>
      <NewContract searchParams={searchParams} />
    </Suspense>
  );
}

async function NewContract({ searchParams }: Pick<PageProps<"/contracts/new">, "searchParams">) {
  await connection();
  await requirePermission({ contract: ["create"] });
  const projects = await getShownProjects();
  const [data, buyers, agents, params] = await Promise.all([getLotsPage(projects), getBuyers(), getActiveAgents(), searchParams]);
  // Each subdivision has its own standard terms; the form switches to them with the lot.
  const defaults = Object.fromEntries(
    await Promise.all(projects.map(async (p) => [p.slug, await getContractDefaults(p.id)] as const)),
  );

  // From an agent's report: their lot is held (Reserved) for it, so it's offered too.
  const reportRow = typeof params.report === "string" ? await getReport(params.report) : null;
  const report = reportRow?.status === "PENDING" ? reportRow : null;

  const available = (data?.lots ?? [])
    .filter((l) => l.status === "AVAILABLE" || l.id === report?.lotId)
    .map((l) => ({
      id: l.id,
      code: l.code,
      block: l.block,
      area: l.area,
      totalPrice: l.totalPrice,
      site: l.site,
      siteName: l.siteName,
    }));

  // Every lot for the map, so taken ones show as taken; only the ones above can be picked.
  const mapLots = (data?.lots ?? []).map((l) => ({
    id: l.id,
    code: l.code,
    block: l.block,
    status: l.status,
    area: l.area,
    project: l.siteName,
    site: l.site,
  }));

  let inquiry: { id: string; clientName: string; phone: string | null; agentId: string; lotId: string | null } | null = null;
  const inquiryId = report ? report.inquiryId : typeof params.inquiry === "string" ? params.inquiry : null;
  if (inquiryId) {
    const [row] = await db.select().from(inquiries).where(eq(inquiries.id, inquiryId));
    if (row && (row.status === "NEW" || row.status === "FOLLOWING_UP")) {
      inquiry = { id: row.id, clientName: row.clientName, phone: row.phone, agentId: row.agentId, lotId: row.lotId };
    }
  }
  const wanted = typeof params.lot === "string" ? params.lot : null;
  const startLot = report
    ? available.find((l) => l.id === report.lotId)
    : (available.find((l) => wanted && matchesLotCode(l.code, wanted)) ?? available.find((l) => l.id === inquiry?.lotId));

  return (
    <div className="dash-enter">
      <PageTitle eyebrow="Sales" title="Reserve a lot">
        {report
          ? `Reported by ${report.agentName}: Lot ${report.lotCode} for ${report.buyerName}. Check the details, set the terms, and save to confirm it. `
          : inquiry
            ? `For ${inquiry.clientName}, from their inquiry. `
            : ""}
        Set the buyer and the terms. The payment schedule below updates as you type.
      </PageTitle>
      {available.length === 0 ? (
        <p className="rounded-lg border border-border/80 bg-card px-6 py-10 text-center text-[0.875rem] text-grey">
          No lots are available to reserve.
        </p>
      ) : (
        <NewContractForm
          lots={available}
          mapLots={mapLots}
          buyers={buyers.map((b) => ({ id: b.id, fullName: b.fullName, phone: b.phone }))}
          agents={agents}
          inquiry={inquiry}
          report={
            report
              ? {
                  id: report.id,
                  agentId: report.agentId,
                  agentName: report.agentName,
                  buyerName: report.buyerName,
                  buyerPhone: report.buyerPhone,
                  countsOn: report.countsOn,
                  receiptNo: report.receiptNo,
                  amount: report.amount,
                }
              : null
          }
          startLotId={startLot?.id}
          today={todayInManila()}
          defaults={defaults}
        />
      )}
    </div>
  );
}
