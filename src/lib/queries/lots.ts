// Data for the Lots page: every saleable lot with its price and papers, and its history.
import "server-only";
import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import { db } from "@/db";
import { BLOCKS, MAP_PLACEMENT } from "@/data/costa-preciosa";
import { auditLogs, blocks, contracts, lots, projects, user } from "@/db/schema";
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

export async function getLotsPage() {
  const [project] = await db.select().from(projects).orderBy(asc(projects.createdAt)).limit(1);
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
  const planOrder = new Map<string, number>();
  BLOCKS.forEach((b, bi) => b.lots.forEach(([letter], li) => planOrder.set(`466-${letter}`, bi * 100 + li)));
  rows.sort((a, b) => (planOrder.get(a.code) ?? 1e6) - (planOrder.get(b.code) ?? 1e6) || a.code.localeCompare(b.code));

  const open = await db
    .select({ lotId: contracts.lotId, id: contracts.id, contractNo: contracts.contractNo })
    .from(contracts)
    .where(ne(contracts.status, "CANCELLED"));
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
    project: { name: project.name },
    placement:
      project.mapLat != null && project.mapLng != null
        ? { lat: Number(project.mapLat), lng: Number(project.mapLng), rotation: Number(project.mapRotation) }
        : MAP_PLACEMENT,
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
