// Data for the Agents and Users pages.
import "server-only";
import { and, desc, eq, inArray, max, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { agentProjects, agents, auditLogs, contracts, inquiries, session, user } from "@/db/schema";

export type LoginState = "NONE" | "ACTIVE" | "DEACTIVATED";

export type AgentRow = {
  id: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  /** SELLING makes sales; LEAD heads a team of selling agents and earns an override on their sales. */
  role: "SELLING" | "LEAD";
  /** A selling agent's lead agent, if they're on a team. */
  leadAgentId: string | null;
  leadName: string | null;
  /** How many active selling agents a lead agent has on their team. */
  teamSize: number;
  /** The subdivisions they work in (project ids), as an admin assigned them. */
  projectIds: string[];
  /** Percent as stored ("5.00"), or null to use the commission rule. */
  commissionRate: string | null;
  active: boolean;
  userId: string | null;
  login: LoginState;
  lastActive: string | null; // ISO
  inquiries: number;
  sales: number; // contracts that aren't cancelled
  createdAt: string;
};

export type UserRow = {
  id: string;
  name: string;
  email: string;
  role: string;
  banned: boolean;
  lastActive: string | null;
  agentId: string | null;
  createdAt: string;
};

export type AuditEvent = {
  id: string;
  entityId: string;
  action: string;
  actor: string | null;
  at: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
};

/** When each user last used Parcela: the newest of their sessions. */
function lastActiveByUser() {
  return db
    .select({ userId: session.userId, at: max(session.updatedAt).as("last_at") })
    .from(session)
    .groupBy(session.userId)
    .as("last_active");
}

export async function getAgents(): Promise<AgentRow[]> {
  const last = lastActiveByUser();
  const inquiryCounts = db
    .select({ agentId: inquiries.agentId, n: sql<number>`count(*)::int`.as("inquiry_n") })
    .from(inquiries)
    .groupBy(inquiries.agentId)
    .as("inquiry_counts");
  const saleCounts = db
    .select({ agentId: contracts.agentId, n: sql<number>`count(*)::int`.as("sale_n") })
    .from(contracts)
    .where(ne(contracts.status, "CANCELLED"))
    .groupBy(contracts.agentId)
    .as("sale_counts");

  const rows = await db
    .select({
      id: agents.id,
      fullName: agents.fullName,
      phone: agents.phone,
      email: agents.email,
      commissionRate: agents.commissionRate,
      role: agents.role,
      leadAgentId: agents.leadAgentId,
      active: agents.active,
      userId: agents.userId,
      banned: user.banned,
      lastActive: last.at,
      inquiries: inquiryCounts.n,
      sales: saleCounts.n,
      createdAt: agents.createdAt,
    })
    .from(agents)
    .leftJoin(user, eq(user.id, agents.userId))
    .leftJoin(last, eq(last.userId, agents.userId))
    .leftJoin(inquiryCounts, eq(inquiryCounts.agentId, agents.id))
    .leftJoin(saleCounts, eq(saleCounts.agentId, agents.id))
    .orderBy(desc(agents.active), agents.fullName);
  const assigned = await db.select({ agentId: agentProjects.agentId, projectId: agentProjects.projectId }).from(agentProjects);

  const nameOf = new Map(rows.map((r) => [r.id, r.fullName]));
  return rows.map((r) => ({
    id: r.id,
    fullName: r.fullName,
    phone: r.phone,
    email: r.email,
    role: r.role,
    leadAgentId: r.leadAgentId,
    leadName: r.leadAgentId ? (nameOf.get(r.leadAgentId) ?? null) : null,
    teamSize: rows.filter((x) => x.leadAgentId === r.id && x.active).length,
    projectIds: assigned.filter((a) => a.agentId === r.id).map((a) => a.projectId),
    commissionRate: r.commissionRate,
    active: r.active,
    userId: r.userId,
    login: !r.userId ? "NONE" : r.banned ? "DEACTIVATED" : "ACTIVE",
    lastActive: r.lastActive ? new Date(r.lastActive).toISOString() : null,
    inquiries: r.inquiries ?? 0,
    sales: r.sales ?? 0,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function getUsers(): Promise<UserRow[]> {
  const last = lastActiveByUser();
  const rows = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      banned: user.banned,
      lastActive: last.at,
      agentId: agents.id,
      createdAt: user.createdAt,
    })
    .from(user)
    .leftJoin(last, eq(last.userId, user.id))
    .leftJoin(agents, eq(agents.userId, user.id))
    .orderBy(user.banned, user.role, user.name);

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    email: r.email,
    role: r.role ?? "agent",
    banned: r.banned ?? false,
    lastActive: r.lastActive ? new Date(r.lastActive).toISOString() : null,
    agentId: r.agentId,
    createdAt: r.createdAt.toISOString(),
  }));
}

/** Who changed what, newest first, for these records. */
export async function getAuditEvents(entity: string, ids: string[]): Promise<AuditEvent[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .select({
      id: auditLogs.id,
      entityId: auditLogs.entityId,
      action: auditLogs.action,
      actor: user.name,
      at: auditLogs.createdAt,
      before: auditLogs.before,
      after: auditLogs.after,
    })
    .from(auditLogs)
    .leftJoin(user, eq(user.id, auditLogs.actorId))
    .where(and(eq(auditLogs.entity, entity), inArray(auditLogs.entityId, ids)))
    .orderBy(desc(auditLogs.createdAt))
    .limit(500);
  return rows.map((r) => ({
    ...r,
    at: r.at.toISOString(),
    before: (r.before as Record<string, unknown> | null) ?? null,
    after: (r.after as Record<string, unknown> | null) ?? null,
  }));
}
