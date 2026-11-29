// Data for the Lots page: every saleable lot with its price and papers, and its history.
import "server-only";
import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import { db } from "@/db";
import { planOrder } from "@/data/projects";
import { type ProjectRef, getProjects } from "@/lib/project";
import type { MapSite } from "@/components/lots/site-map";
import { auditLogs, blocks, contracts, lots, user } from "@/db/schema";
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
  /** The reservation or sale on this lot, if any (not cancelled). */
  contract: { id: string; contractNo: string } | null;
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

export async function getLotsPage(project: ProjectRef | null) {
  if (!project) return null;

  const rows = await db
    .select({
      id: lots.id,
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
    .where(and(eq(lots.projectId, project.id), eq(lots.type, "SALEABLE")));

  // Plan order: Block 1, 2A, 2B, 3, 4, and A, B, C… within each block.
  const order = planOrder(project.plan);
  rows.sort((a, b) => (order.get(a.code) ?? 1e6) - (order.get(b.code) ?? 1e6) || a.code.localeCompare(b.code));

  const open = await db
    .select({ lotId: contracts.lotId, id: contracts.id, contractNo: contracts.contractNo })
    .from(contracts)
    .innerJoin(lots, eq(lots.id, contracts.lotId))
    .where(and(ne(contracts.status, "CANCELLED"), eq(lots.projectId, project.id)));
  const contractByLot = new Map(open.map((c) => [c.lotId, { id: c.id, contractNo: c.contractNo }]));
  const lotRows: LotRow[] = rows.map((r) => ({ ...r, area: Number(r.area), contract: contractByLot.get(r.id) ?? null }));

  // Who changed what, newest first. Small project, so the whole history fits in one query.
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
        .limit(500)
    : [];

  return {
    project: { name: project.name, slug: project.slug },
    placement: project.placement,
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

/**
 * Every subdivision with its lots' statuses, for the satellite overview on the Lots page,
 * which shows all the sites on one map. Light: no prices, papers or history.
 */
export async function getMapSites(): Promise<MapSite[]> {
  const list = await getProjects();
  if (!list.length) return [];
  const rows = await db
    .select({
      projectId: lots.projectId,
      code: lots.code,
      block: blocks.name,
      area: lots.area,
      status: lots.status,
      notes: lots.notes,
    })
    .from(lots)
    .leftJoin(blocks, eq(blocks.id, lots.blockId))
    .where(eq(lots.type, "SALEABLE"));
  return list.map((p) => ({
    slug: p.slug,
    name: p.name,
    placement: p.placement,
    lots: rows
      .filter((r) => r.projectId === p.id)
      .map((r) => ({ code: r.code, block: r.block, area: Number(r.area), status: r.status, notes: r.notes })),
  }));
}
