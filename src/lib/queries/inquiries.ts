// Data for the Inquiries pages: the admin's view of everyone's, and an agent's own.
import "server-only";
import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { BLOCKS } from "@/data/costa-preciosa";
import { agents, blocks, inquiries, lots, projects } from "@/db/schema";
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

export type LotOption = { id: string; code: string; block: string | null; status: LotStatus };
export type AgentOption = { id: string; name: string };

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

/** Saleable lots for the lot picker, in plan order. */
export async function getLotOptions(): Promise<LotOption[]> {
  const [project] = await db.select({ id: projects.id }).from(projects).orderBy(asc(projects.createdAt)).limit(1);
  if (!project) return [];
  const rows = await db
    .select({ id: lots.id, code: lots.code, block: blocks.name, status: lots.status })
    .from(lots)
    .leftJoin(blocks, eq(blocks.id, lots.blockId))
    .where(and(eq(lots.projectId, project.id), eq(lots.type, "SALEABLE")));
  const order = new Map<string, number>();
  BLOCKS.forEach((b, bi) => b.lots.forEach(([letter], li) => order.set(`466-${letter}`, bi * 100 + li)));
  return rows.sort((a, b) => (order.get(a.code) ?? 1e6) - (order.get(b.code) ?? 1e6));
}

export async function getActiveAgents(): Promise<AgentOption[]> {
  return db
    .select({ id: agents.id, name: agents.fullName })
    .from(agents)
    .where(eq(agents.active, true))
    .orderBy(agents.fullName);
}

/** The agent record behind a login, if there is one. */
export async function getAgentForUser(userId: string) {
  const [row] = await db.select().from(agents).where(eq(agents.userId, userId));
  return row ?? null;
}
