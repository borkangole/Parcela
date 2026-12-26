// Reservations agents report from their phones: the office's list to confirm, and each
// agent's own list.
import "server-only";
import { and, desc, eq, gte, inArray, or } from "drizzle-orm";
import { db } from "@/db";
import { agents, contracts, lots, projects, reservationReports } from "@/db/schema";
import { proofsFor } from "@/lib/proofs";

export type ReportStatus = "PENDING" | "CONFIRMED" | "REJECTED";

export type ReportRow = {
  id: string;
  status: ReportStatus;
  agentId: string;
  agentName: string;
  lotId: string;
  lotCode: string;
  site: string; // subdivision name
  buyerName: string;
  buyerPhone: string | null;
  receiptNo: string;
  amount: number; // centavos
  method: string;
  referenceNo: string | null;
  notes: string | null;
  inquiryId: string | null;
  countsOn: string; // YYYY-MM-DD
  reportedAt: string; // ISO
  rejectReason: string | null;
  contractId: string | null;
  contractNo: string | null;
  /** The agent's photo or PDF of the payment, if they attached one. */
  proofId: string | null;
};

const cents = (s: string) => Math.round(Number(s) * 100);

async function select(where: ReturnType<typeof and>) {
  const rows = await db
    .select({
      r: reservationReports,
      agentName: agents.fullName,
      lotCode: lots.code,
      site: projects.name,
      contractNo: contracts.contractNo,
    })
    .from(reservationReports)
    .innerJoin(agents, eq(agents.id, reservationReports.agentId))
    .innerJoin(lots, eq(lots.id, reservationReports.lotId))
    .innerJoin(projects, eq(projects.id, lots.projectId))
    .leftJoin(contracts, eq(contracts.id, reservationReports.contractId))
    .where(where)
    .orderBy(desc(reservationReports.createdAt));
  const proofs = await proofsFor("report", rows.map((x) => x.r.id));
  return rows.map(
    ({ r, agentName, lotCode, site, contractNo }): ReportRow => ({
      id: r.id,
      status: r.status,
      agentId: r.agentId,
      agentName,
      lotId: r.lotId,
      lotCode,
      site,
      buyerName: r.buyerName,
      buyerPhone: r.buyerPhone,
      receiptNo: r.receiptNo,
      amount: cents(r.amount),
      method: r.method,
      referenceNo: r.referenceNo,
      notes: r.notes,
      inquiryId: r.inquiryId,
      countsOn: r.countsOn,
      reportedAt: r.createdAt.toISOString(),
      rejectReason: r.rejectReason,
      contractId: r.contractId,
      contractNo,
      proofId: proofs.get(r.id) ?? null,
    }),
  );
}

/** Reports waiting for the office, oldest first (given subdivisions, or all). */
export async function getPendingReports(projectIds?: string[]) {
  const rows = await select(
    and(
      eq(reservationReports.status, "PENDING"),
      projectIds ? inArray(lots.projectId, projectIds.length ? projectIds : ["-"]) : undefined,
    ),
  );
  return rows.reverse();
}

/** One report, any status. */
export async function getReport(id: string) {
  const [row] = await select(and(eq(reservationReports.id, id)));
  return row ?? null;
}

/** An agent's own reports: every one still waiting, and those decided in the last 14 days. */
export async function getMyReports(agentId: string) {
  const since = new Date(Date.now() - 14 * 864e5);
  return select(
    and(
      eq(reservationReports.agentId, agentId),
      or(eq(reservationReports.status, "PENDING"), gte(reservationReports.decidedAt, since)),
    ),
  );
}
