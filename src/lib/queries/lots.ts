// Data for the Lots page: every saleable lot in every subdivision, its price and papers, and its history.
import "server-only";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { db } from "@/db";
import { planOrder } from "@/data/projects";
import { type ProjectRef, getProjects } from "@/lib/project";
import type { MapSite } from "@/components/lots/site-map";
import { agents, auditLogs, blocks, contracts, lots, reservationReports, user } from "@/db/schema";
import type { LotStatus } from "@/components/lots/lot-status";

export type LotRow = {
  id: string;
  code: string;
  block: string | null;
  area: number;
  status: LotStatus;
  /** Pesos as strings ("1500.00"), exactly as stored. Null until a price is set. */
  pricePerSqm: string | null;
  totalPrice: string | null;
  titleNo: string | null;
  taxDeclarationNo: string | null;
  notes: string | null;
  /** Which subdivision: its slug and its name. */
  site: string;
  siteName: string;
  /** The reservation or sale on this lot, if any (not cancelled). */
  contract: { id: string; contractNo: string } | null;
  /** An agent's reported reservation holding this lot, waiting for the office. */
  report: { id: string; agentName: string; buyerName: string } | null;
};

export type LotEvent = {
  id: string;
  lotId: string;
  action: string;
  actor: string | null;
  at: string; // ISO date
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
};

/**
 * Every saleable lot in the given subdivisions (all of them by default), subdivision by
 * subdivision in plan order, with history.
 */
export async function getLotsPage(only?: ProjectRef[]) {
  const list = only ?? (await getProjects());
  if (!list.length) return null;

  const rows = await db
    .select({
      id: lots.id,
      projectId: lots.projectId,
      code: lots.code,
      block: blocks.name,
      area: lots.area,
      status: lots.status,
      pricePerSqm: lots.pricePerSqm,
      totalPrice: lots.totalPrice,
      titleNo: lots.titleNo,
      taxDeclarationNo: lots.taxDeclarationNo,
      notes: lots.notes,
    })
    .from(lots)
    .leftJoin(blocks, eq(blocks.id, lots.blockId))
    .where(and(eq(lots.type, "SALEABLE"), inArray(lots.projectId, list.map((p) => p.id))));

  const open = await db
    .select({ lotId: contracts.lotId, id: contracts.id, contractNo: contracts.contractNo })
    .from(contracts)
    .where(ne(contracts.status, "CANCELLED"));
  const contractByLot = new Map(open.map((c) => [c.lotId, { id: c.id, contractNo: c.contractNo }]));
  const held = await db
    .select({ lotId: reservationReports.lotId, id: reservationReports.id, agentName: agents.fullName, buyerName: reservationReports.buyerName })
    .from(reservationReports)
    .innerJoin(agents, eq(agents.id, reservationReports.agentId))
    .where(eq(reservationReports.status, "PENDING"));
  const reportByLot = new Map(held.map((h) => [h.lotId, { id: h.id, agentName: h.agentName, buyerName: h.buyerName }]));

  // Subdivisions in order, then plan order within each: blocks in order, lots in order.
  const lotRows: LotRow[] = [];
  for (const p of list) {
    const order = planOrder(p.plan);
    const mine = rows
      .filter((r) => r.projectId === p.id)
      .sort((a, b) => (order.get(a.code) ?? 1e6) - (order.get(b.code) ?? 1e6) || a.code.localeCompare(b.code));
    for (const r of mine) {
      lotRows.push({
        id: r.id,
        code: r.code,
        block: r.block,
        area: Number(r.area),
        status: r.status,
        pricePerSqm: r.pricePerSqm,
        totalPrice: r.totalPrice,
        titleNo: r.titleNo,
        taxDeclarationNo: r.taxDeclarationNo,
        notes: r.notes,
        site: p.slug,
        siteName: p.name,
        contract: contractByLot.get(r.id) ?? null,
        report: reportByLot.get(r.id) ?? null,
      });
    }
  }

  // Who changed what, newest first. Small enough for the whole history in one query.
  const events = lotRows.length
    ? await db
        .select({
          id: auditLogs.id,
          lotId: auditLogs.entityId,
          action: auditLogs.action,
          actor: user.name,
          at: auditLogs.createdAt,
          before: auditLogs.before,
          after: auditLogs.after,
        })
        .from(auditLogs)
        .leftJoin(user, eq(user.id, auditLogs.actorId))
        .where(and(eq(auditLogs.entity, "lot"), inArray(auditLogs.entityId, lotRows.map((l) => l.id))))
        .orderBy(desc(auditLogs.createdAt))
        .limit(1000)
    : [];

  // Each subdivision with its lots, for the maps.
  const sites: MapSite[] = list.map((p) => ({
    slug: p.slug,
    name: p.name,
    placement: p.placement,
    lots: lotRows.filter((l) => l.site === p.slug),
  }));

  return {
    sites,
    lots: lotRows,
    events: events.map(
      (e): LotEvent => ({
        ...e,
        at: e.at.toISOString(),
        before: (e.before as Record<string, unknown> | null) ?? null,
        after: (e.after as Record<string, unknown> | null) ?? null,
      }),
    ),
  };
}
