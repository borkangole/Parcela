// Data for the Inquiries pages: the admin's view of everyone's, and an agent's own.
import "server-only";
import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { planOrder } from "@/data/projects";
import { agentProjects, agents, blocks, inquiries, lots, projects } from "@/db/schema";
import { getProjects } from "@/lib/project";
import type { LotStatus } from "@/components/lots/lot-status";
import { type InquirySource, type InquiryStatus, isOpen, normalizePhone } from "@/lib/inquiries";

export type InquiryRow = {
  id: string;
  clientName: string;
  phone: string | null;
  status: InquiryStatus;
  source: InquirySource | null;
  followUpOn: string | null; // YYYY-MM-DD
  notes: string | null;
  agentId: string;
  agentName: string;
  lotId: string | null;
  lotCode: string | null;
  createdAt: string;
  updatedAt: string;
  /** Another agent also has an open inquiry for this phone number. Only shown to admins. */
  sharedWith: string[];
};

export type LotOption = {
  id: string;
  code: string;
  block: string | null;
  status: LotStatus;
  /** Square metres, for the map. */
  area: number;
  /** Project name. */
  project: string;
  /** Project slug, to match agents who work there. */
  site: string;
};
/** An agent to pick, with the subdivisions (slugs) they work in. */
export type AgentOption = { id: string; name: string; role: "SELLING" | "LEAD"; sites: string[] };

/** Every inquiry, or one agent's. Newest activity first. */
export async function getInquiries(onlyAgentId?: string): Promise<InquiryRow[]> {
  const rows = await db
    .select({
      id: inquiries.id,
      clientName: inquiries.clientName,
      phone: inquiries.phone,
      status: inquiries.status,
      source: inquiries.source,
      followUpOn: inquiries.followUpOn,
      notes: inquiries.notes,
      agentId: inquiries.agentId,
      agentName: agents.fullName,
      lotId: inquiries.lotId,
      lotCode: lots.code,
      createdAt: inquiries.createdAt,
      updatedAt: inquiries.updatedAt,
    })
    .from(inquiries)
    .innerJoin(agents, eq(agents.id, inquiries.agentId))
    .leftJoin(lots, eq(lots.id, inquiries.lotId))
    .where(onlyAgentId ? eq(inquiries.agentId, onlyAgentId) : undefined)
    .orderBy(desc(inquiries.updatedAt));

  // Same client with two agents? Group open inquiries by phone number.
  const agentsByPhone = new Map<string, Set<string>>();
  if (!onlyAgentId) {
    for (const r of rows) {
      const p = normalizePhone(r.phone);
      if (!p || !isOpen(r.status)) continue;
      agentsByPhone.set(p, (agentsByPhone.get(p) ?? new Set()).add(r.agentName));
    }
  }

  return rows.map((r) => {
    const p = normalizePhone(r.phone);
    const others = p && isOpen(r.status) ? [...(agentsByPhone.get(p) ?? [])].filter((n) => n !== r.agentName) : [];
    return {
      ...r,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      sharedWith: others,
    };
  });
}

/**
 * Saleable lots for the lot pickers: project by project, in plan order. Every project, or
 * only the ones given (an agent's own subdivisions).
 */
export async function getLotOptions(only?: { id: string }[]): Promise<LotOption[]> {
  const all = await getProjects();
  const list = only ? all.filter((p) => only.some((o) => o.id === p.id)) : all;
  const rows = await db
    .select({ id: lots.id, code: lots.code, block: blocks.name, status: lots.status, area: lots.area, projectId: lots.projectId })
    .from(lots)
    .leftJoin(blocks, eq(blocks.id, lots.blockId))
    .where(eq(lots.type, "SALEABLE"));
  return list.flatMap((p) => {
    const order = planOrder(p.plan);
    return rows
      .filter((r) => r.projectId === p.id)
      .sort((a, b) => (order.get(a.code) ?? 1e6) - (order.get(b.code) ?? 1e6))
      .map(({ projectId: _, ...r }) => ({ ...r, area: Number(r.area), project: p.name, site: p.slug }));
  });
}

export async function getActiveAgents(): Promise<AgentOption[]> {
  const [rows, places, list] = await Promise.all([
    db
      .select({ id: agents.id, name: agents.fullName, role: agents.role })
      .from(agents)
      .where(eq(agents.active, true))
      .orderBy(agents.fullName),
    db.select().from(agentProjects),
    getProjects(),
  ]);
  const slug = new Map(list.map((p) => [p.id, p.slug]));
  return rows.map((r) => ({
    ...r,
    sites: places.filter((p) => p.agentId === r.id).flatMap((p) => slug.get(p.projectId) ?? []),
  }));
}

/** Whether an agent works in the subdivision a lot is in. */
export async function agentWorksIn(agentId: string, lotId: string) {
  const [row] = await db
    .select({ agentId: agentProjects.agentId })
    .from(agentProjects)
    .innerJoin(lots, eq(lots.projectId, agentProjects.projectId))
    .where(and(eq(agentProjects.agentId, agentId), eq(lots.id, lotId)));
  return Boolean(row);
}

/** Whether a lot's subdivision is open to agents (some are the office's only while set up). */
export async function lotOpenToAgents(lotId: string) {
  const [row] = await db
    .select({ open: projects.openToAgents })
    .from(lots)
    .innerJoin(projects, eq(projects.id, lots.projectId))
    .where(eq(lots.id, lotId));
  return Boolean(row?.open);
}

/** Whether agents may report reservations on this lot's subdivision (off: the office reserves). */
export async function lotAgentsReport(lotId: string) {
  const [row] = await db
    .select({ on: projects.agentsReport })
    .from(lots)
    .innerJoin(projects, eq(projects.id, lots.projectId))
    .where(eq(lots.id, lotId));
  return Boolean(row?.on);
}

/** The agent record behind a login, if there is one. */
export async function getAgentForUser(userId: string) {
  const [row] = await db.select().from(agents).where(eq(agents.userId, userId));
  return row ?? null;
}
