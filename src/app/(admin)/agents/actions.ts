"use server";

// Changes to agents. Admins only; every change is written to the audit log.
import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { agentProjects, agents, auditLogs, projects, user } from "@/db/schema";
import { AccountError, createLogin, removeLogin, setLoginActive } from "@/lib/accounts";
import { MIN_PASSWORD } from "@/lib/passwords";
import { requirePermission } from "@/lib/session";

export type AgentResult = { ok: true; message: string; agentId?: string } | { ok: false; error: string };

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => s || null);

const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(200)
  .transform((s) => s || null)
  .refine((s) => s === null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s), "That email address doesn't look right.");

// "5", "5.5", "12.25" → "5.00", "5.50", "12.25". Empty → null (use the commission rule).
const rate = z
  .string()
  .trim()
  .transform((s) => s.replace(/%$/, "").trim())
  .refine((s) => s === "" || /^\d{1,2}(\.\d{1,2})?$|^100(\.0{1,2})?$/.test(s), "Enter a rate from 0 to 100, like 5 or 4.5.")
  .transform((s) => (s === "" ? null : Number(s).toFixed(2)));

const AgentFields = z.object({
  fullName: z.string().trim().min(2, "Enter the agent's full name.").max(120),
  phone: text(40),
  email,
  commissionRate: rate,
  role: z.enum(["SELLING", "LEAD"]),
  leadAgentId: z
    .string()
    .trim()
    .transform((s) => s || null),
  projectIds: z.array(z.string().min(1)).min(1, "Pick at least one subdivision they work in.").max(20),
});

type Team = { role: "SELLING" | "LEAD"; leadAgentId: string | null; projectIds: string[] };

/**
 * Checks the agent's place: a lead agent has no lead of their own; a selling agent's lead
 * must be an active lead agent; every subdivision must exist. Returns an error, or null.
 */
async function teamProblem(d: Team, selfId?: string): Promise<string | null> {
  if (d.role === "LEAD" && d.leadAgentId) return "A lead agent can't have a lead of their own.";
  if (d.leadAgentId) {
    if (d.leadAgentId === selfId) return "An agent can't be their own lead.";
    const [lead] = await db.select().from(agents).where(eq(agents.id, d.leadAgentId));
    if (!lead || lead.role !== "LEAD") return "Pick a lead agent from the list.";
    if (!lead.active) return `${lead.fullName} is deactivated. Pick an active lead agent.`;
  }
  const found = await db.select({ id: projects.id }).from(projects).where(inArray(projects.id, d.projectIds));
  if (found.length !== new Set(d.projectIds).size) return "A subdivision you picked no longer exists. Reload the page.";
  if (selfId && d.role === "SELLING") {
    const team = await db
      .select({ id: agents.id })
      .from(agents)
      .where(and(eq(agents.leadAgentId, selfId), eq(agents.active, true)));
    if (team.length) {
      return `${team.length === 1 ? "One agent is" : `${team.length} agents are`} on this lead's team. Move them to another lead first.`;
    }
  }
  return null;
}

async function projectNames(ids: string[]) {
  if (!ids.length) return [];
  const rows = await db.select({ id: projects.id, name: projects.name }).from(projects).where(inArray(projects.id, ids));
  return rows.map((r) => r.name).sort();
}

async function agentName(id: string | null) {
  if (!id) return null;
  const [a] = await db.select({ name: agents.fullName }).from(agents).where(eq(agents.id, id));
  return a?.name ?? null;
}

const NewAgent = AgentFields.extend({
  login: z.boolean(),
  password: z.string().max(200),
});

function firstError(err: z.ZodError) {
  return err.issues[0]?.message ?? "Check the form and try again.";
}

function refresh() {
  revalidatePath("/agents");
  revalidatePath("/users");
  revalidatePath("/dashboard");
  revalidatePath("/inquiries");
  revalidatePath("/agent", "layout");
}

async function emailTaken(address: string, exceptAgentId?: string, exceptUserId?: string | null) {
  const [a] = await db.select({ id: agents.id }).from(agents).where(eq(agents.email, address));
  if (a && a.id !== exceptAgentId) return true;
  const [u] = await db.select({ id: user.id }).from(user).where(eq(user.email, address));
  return Boolean(u && u.id !== exceptUserId);
}

export async function createAgent(input: unknown): Promise<AgentResult> {
  const admin = await requirePermission({ agent: ["manage"], user: ["create"] });
  const parsed = NewAgent.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstError(parsed.error) };
  const d = parsed.data;

  if (d.login && !d.email) return { ok: false, error: "A login needs an email address. Add one, or untick the login." };
  if (d.login && d.password.length < MIN_PASSWORD) return { ok: false, error: "The password needs at least 8 characters." };
  if (d.email && (await emailTaken(d.email))) return { ok: false, error: "Another agent or account already uses this email." };
  const problem = await teamProblem(d);
  if (problem) return { ok: false, error: problem };

  // The login first: if it fails, nothing has been saved yet.
  let userId: string | null = null;
  if (d.login && d.email) {
    try {
      userId = (await createLogin({ name: d.fullName, email: d.email, password: d.password, role: "agent" })) ?? null;
    } catch (err) {
      if (err instanceof AccountError) return { ok: false, error: err.message };
      throw err;
    }
  }

  try {
    const agentId = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(agents)
        .values({
          fullName: d.fullName,
          phone: d.phone,
          email: d.email,
          commissionRate: d.commissionRate,
          role: d.role,
          leadAgentId: d.role === "SELLING" ? d.leadAgentId : null,
          userId,
        })
        .returning({ id: agents.id });
      await tx.insert(agentProjects).values([...new Set(d.projectIds)].map((projectId) => ({ agentId: row.id, projectId })));
      await tx.insert(auditLogs).values({
        actorId: admin.id,
        action: "agent.created",
        entity: "agent",
        entityId: row.id,
        after: {
          fullName: d.fullName,
          phone: d.phone,
          email: d.email,
          commissionRate: d.commissionRate,
          role: d.role,
          lead: await agentName(d.role === "SELLING" ? d.leadAgentId : null),
          subdivisions: await projectNames(d.projectIds),
          login: Boolean(userId),
        },
      });
      return row.id;
    });
    refresh();
    return { ok: true, message: `${d.fullName} was added.`, agentId };
  } catch (err) {
    if (userId) await removeLogin(userId);
    throw err;
  }
}

const EditAgent = AgentFields.extend({ id: z.string().min(1) });

export async function updateAgent(input: unknown): Promise<AgentResult> {
  const admin = await requirePermission({ agent: ["manage"] });
  const parsed = EditAgent.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstError(parsed.error) };
  const d = parsed.data;

  const [agent] = await db.select().from(agents).where(eq(agents.id, d.id));
  if (!agent) return { ok: false, error: "That agent no longer exists." };
  if (agent.userId && !d.email) return { ok: false, error: "This agent signs in with their email, so it can't be empty." };
  if (d.email && (await emailTaken(d.email, agent.id, agent.userId))) {
    return { ok: false, error: "Another agent or account already uses this email." };
  }
  const problem = await teamProblem(d, agent.id);
  if (problem) return { ok: false, error: problem };

  const next = {
    fullName: d.fullName,
    phone: d.phone,
    email: d.email,
    commissionRate: d.commissionRate,
    role: d.role,
    leadAgentId: d.role === "SELLING" ? d.leadAgentId : null,
  };
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  for (const key of Object.keys(next) as (keyof typeof next)[]) {
    const was = agent[key];
    const now = next[key];
    const same = key === "commissionRate" ? Number(was ?? NaN) === Number(now ?? NaN) || was === now : was === now;
    if (!same) {
      // The lead is recorded by name, so History reads well.
      if (key === "leadAgentId") {
        before.lead = await agentName(was as string | null);
        after.lead = await agentName(now as string | null);
      } else {
        before[key] = was;
        after[key] = now;
      }
    }
  }
  const had = (await db.select({ id: agentProjects.projectId }).from(agentProjects).where(eq(agentProjects.agentId, agent.id))).map(
    (r) => r.id,
  );
  const want = [...new Set(d.projectIds)];
  const placesChanged = had.length !== want.length || want.some((p) => !had.includes(p));
  if (placesChanged) {
    before.subdivisions = await projectNames(had);
    after.subdivisions = await projectNames(want);
  }
  if (Object.keys(after).length === 0) return { ok: true, message: "Nothing changed." };

  await db.transaction(async (tx) => {
    await tx.update(agents).set(next).where(eq(agents.id, agent.id));
    if (placesChanged) {
      await tx.delete(agentProjects).where(eq(agentProjects.agentId, agent.id));
      await tx.insert(agentProjects).values(want.map((projectId) => ({ agentId: agent.id, projectId })));
    }
    // Their login shows the same name and signs in with the same email.
    if (agent.userId && ("fullName" in after || "email" in after)) {
      await tx
        .update(user)
        .set({ name: d.fullName, ...(d.email ? { email: d.email } : {}) })
        .where(eq(user.id, agent.userId));
    }
    await tx.insert(auditLogs).values({
      actorId: admin.id,
      action: "agent.updated",
      entity: "agent",
      entityId: agent.id,
      before,
      after,
    });
  });

  refresh();
  return { ok: true, message: "email" in after && agent.userId ? "Saved. They now sign in with the new email." : "Saved." };
}

const GiveLogin = z.object({ id: z.string().min(1), password: z.string().max(200) });

/** A login for an agent who doesn't have one yet. */
export async function createAgentLogin(input: unknown): Promise<AgentResult> {
  const admin = await requirePermission({ agent: ["manage"], user: ["create"] });
  const parsed = GiveLogin.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Something's wrong with that request. Reload the page and try again." };
  const { id, password } = parsed.data;
  if (password.length < MIN_PASSWORD) return { ok: false, error: "The password needs at least 8 characters." };

  const [agent] = await db.select().from(agents).where(eq(agents.id, id));
  if (!agent) return { ok: false, error: "That agent no longer exists." };
  if (agent.userId) return { ok: false, error: "This agent already has a login." };
  if (!agent.email) return { ok: false, error: "Add the agent's email first. It's what they sign in with." };
  if (!agent.active) return { ok: false, error: "Reactivate this agent before giving them a login." };

  let userId: string;
  try {
    userId = (await createLogin({ name: agent.fullName, email: agent.email, password, role: "agent" }))!;
  } catch (err) {
    if (err instanceof AccountError) return { ok: false, error: err.message };
    throw err;
  }

  try {
    await db.transaction(async (tx) => {
      await tx.update(agents).set({ userId }).where(eq(agents.id, agent.id));
      await tx.insert(auditLogs).values({
        actorId: admin.id,
        action: "agent.login_created",
        entity: "agent",
        entityId: agent.id,
        after: { email: agent.email },
      });
    });
  } catch (err) {
    await removeLogin(userId);
    throw err;
  }

  refresh();
  return { ok: true, message: `${agent.fullName} can now sign in.` };
}

const Active = z.object({ id: z.string().min(1), active: z.boolean() });

/** Deactivate: off the active list, and their login (if any) can't sign in. Records stay. */
export async function setAgentActive(input: unknown): Promise<AgentResult> {
  const admin = await requirePermission({ agent: ["manage"], user: ["ban"] });
  const parsed = Active.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Something's wrong with that request. Reload the page and try again." };
  const { id, active } = parsed.data;

  const [agent] = await db.select().from(agents).where(eq(agents.id, id));
  if (!agent) return { ok: false, error: "That agent no longer exists." };
  if (agent.active === active) return { ok: true, message: "Nothing changed." };

  if (agent.userId) {
    try {
      await setLoginActive(agent.userId, active);
    } catch (err) {
      if (err instanceof AccountError) return { ok: false, error: err.message };
      throw err;
    }
  }

  await db.transaction(async (tx) => {
    await tx.update(agents).set({ active }).where(eq(agents.id, agent.id));
    await tx.insert(auditLogs).values({
      actorId: admin.id,
      action: active ? "agent.reactivated" : "agent.deactivated",
      entity: "agent",
      entityId: agent.id,
      before: { active: agent.active },
      after: { active },
    });
  });

  refresh();
  return {
    ok: true,
    message: active
      ? `${agent.fullName} is active again.`
      : `${agent.fullName} is deactivated${agent.userId ? " and signed out" : ""}. Their records stay.`,
  };
}
