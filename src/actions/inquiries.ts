"use server";

// Adding and updating inquiries, from the admin pages and from agents' phones.
//
// Agents can only add inquiries for themselves and only change their own. Admins can do
// both for any agent and move an inquiry to another agent. Every change is logged.
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { agents, auditLogs, inquiries, lots } from "@/db/schema";
import {
  INQUIRY_SOURCES,
  INQUIRY_STATUS_LABEL,
  INQUIRY_STATUSES,
  isOpen,
  MANUAL_STATUSES,
  normalizePhone,
} from "@/lib/inquiries";
import { can } from "@/lib/permissions";
import { agentWorksIn, getAgentForUser, lotOpenToAgents } from "@/lib/queries/inquiries";
import { requirePermission } from "@/lib/session";

export type InquiryResult = { ok: true; message: string; id: string } | { ok: false; error: string };

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => s || null);

const Input = z.object({
  id: z.string().optional(),
  clientName: z.string().trim().min(2, "Enter the client's name.").max(120),
  phone: optional(40).refine((p) => p === null || normalizePhone(p) !== null, "That phone number looks too short."),
  lotId: optional(40),
  source: z
    .enum(["", ...INQUIRY_SOURCES])
    .transform((s) => (s === "" ? null : s))
    .optional(),
  followUpOn: z
    .string()
    .trim()
    .refine((s) => s === "" || /^\d{4}-\d{2}-\d{2}$/.test(s), "Pick a follow-up date.")
    .transform((s) => s || null),
  status: z.enum(INQUIRY_STATUSES).optional(),
  note: optional(1000),
  agentId: z.string().optional(),
});

function refresh() {
  revalidatePath("/inquiries");
  revalidatePath("/agent");
  revalidatePath("/dashboard");
  revalidatePath("/agents");
}

/** Add a new inquiry (no id) or update one (with id). */
export async function saveInquiry(raw: unknown): Promise<InquiryResult> {
  const user = await requirePermission({ inquiry: ["manage"] });
  const isAdmin = can(user.role, { agent: ["manage"] });
  const parsed = Input.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form and try again." };
  const d = parsed.data;

  // Who's acting: an admin, or an agent (who must have an active agent record).
  const me = isAdmin ? null : await getAgentForUser(user.id);
  if (!isAdmin && (!me || !me.active)) {
    return { ok: false, error: "Your login isn't linked to an active agent. Ask an admin to check the Agents page." };
  }

  // The lot, if one was picked, must be a real saleable lot.
  let lotCode: string | null = null;
  if (d.lotId) {
    const [lot] = await db.select({ code: lots.code, type: lots.type }).from(lots).where(eq(lots.id, d.lotId));
    if (!lot || lot.type !== "SALEABLE") return { ok: false, error: "That lot can't be picked. Reload the page and try again." };
    lotCode = lot.code;
  }

  // An agent always works their own inquiries; an admin picks the agent.
  let agentId = me?.id ?? null;
  if (isAdmin && d.agentId) {
    const [agent] = await db.select({ id: agents.id, active: agents.active }).from(agents).where(eq(agents.id, d.agentId));
    if (!agent || !agent.active) return { ok: false, error: "Pick an active agent." };
    agentId = agent.id;
  }
  // An agent can't note a lot in a subdivision that isn't open to agents yet.
  if (!isAdmin && d.lotId && !(await lotOpenToAgents(d.lotId))) {
    return { ok: false, error: "That subdivision isn't open to agents yet. Leave the lot empty, or ask the office." };
  }
  // The lot must be in a subdivision the agent works in.
  if (d.lotId && agentId && !(await agentWorksIn(agentId, d.lotId))) {
    return {
      ok: false,
      error: isAdmin
        ? "That agent doesn't work in this lot's subdivision. Pick another agent or lot, or change it on the Agents page."
        : "That lot is in a subdivision you're not assigned to. Ask the office if you should be.",
    };
  }

  const result = d.id
    ? await update(d.id, d, { userId: user.id, isAdmin, myAgentId: me?.id ?? null, agentId, lotCode })
    : await create(d, { userId: user.id, agentId, lotCode });
  if (result.ok) refresh();
  return result;
}

type Fields = z.infer<typeof Input>;

async function create(d: Fields, ctx: { userId: string; agentId: string | null; lotCode: string | null }): Promise<InquiryResult> {
  if (!ctx.agentId) return { ok: false, error: "Pick the agent handling this client." };

  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(inquiries)
      .values({
        agentId: ctx.agentId!,
        clientName: d.clientName,
        phone: d.phone,
        lotId: d.lotId,
        source: d.source ?? null,
        followUpOn: d.followUpOn,
        notes: d.note,
      })
      .returning({ id: inquiries.id });
    await tx.insert(auditLogs).values({
      actorId: ctx.userId,
      action: "inquiry.created",
      entity: "inquiry",
      entityId: row.id,
      after: { clientName: d.clientName, phone: d.phone, lot: ctx.lotCode, followUpOn: d.followUpOn, note: d.note },
    });
    return row.id;
  });

  // The same client already talking to another agent? Flag it; an admin sorts it out.
  const phone = normalizePhone(d.phone);
  if (phone) {
    const others = await db
      .select({ phone: inquiries.phone, status: inquiries.status, agentId: inquiries.agentId })
      .from(inquiries);
    const clash = others.some((o) => o.agentId !== ctx.agentId && isOpen(o.status) && normalizePhone(o.phone) === phone);
    if (clash) {
      return {
        ok: true,
        id,
        message: "Saved. Another agent is already talking to this client, so an admin will check who handles them.",
      };
    }
  }
  return { ok: true, id, message: `${d.clientName} was added.` };
}

async function update(
  id: string,
  d: Fields,
  ctx: { userId: string; isAdmin: boolean; myAgentId: string | null; agentId: string | null; lotCode: string | null },
): Promise<InquiryResult> {
  const [current] = await db
    .select({ inquiry: inquiries, lotCode: lots.code })
    .from(inquiries)
    .leftJoin(lots, eq(lots.id, inquiries.lotId))
    .where(eq(inquiries.id, id));
  if (!current) return { ok: false, error: "That inquiry no longer exists." };
  const was = current.inquiry;
  if (!ctx.isAdmin && was.agentId !== ctx.myAgentId) return { ok: false, error: "This inquiry belongs to another agent." };

  // Status: set by hand among New / Following up / Lost. Reserved comes with a contract.
  let status = d.status ?? was.status;
  if (status !== was.status) {
    if (was.status === "RESERVED") return { ok: false, error: "This client has reserved a lot. The status follows their contract." };
    if (!MANUAL_STATUSES.includes(status)) return { ok: false, error: "Reserved is set when a contract is made." };
  }
  // Adding a note to a new inquiry means the agent has reached out.
  if (status === "NEW" && was.status === "NEW" && d.note) status = "FOLLOWING_UP";
  // A lost client needs no follow-up.
  const followUpOn = status === "LOST" ? null : d.followUpOn;

  const next = {
    clientName: d.clientName,
    phone: d.phone,
    lotId: d.lotId,
    source: d.source === undefined ? was.source : d.source,
    followUpOn,
    status,
    agentId: ctx.isAdmin && ctx.agentId ? ctx.agentId : was.agentId,
    notes: d.note ?? was.notes,
  };

  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  for (const key of ["clientName", "phone", "lotId", "source", "followUpOn", "status", "agentId"] as const) {
    if (next[key] !== was[key]) {
      before[key === "lotId" ? "lot" : key] = key === "lotId" ? current.lotCode : was[key];
      after[key === "lotId" ? "lot" : key] = key === "lotId" ? ctx.lotCode : next[key];
    }
  }
  if (Object.keys(after).length === 0 && !d.note) return { ok: true, id, message: "Nothing changed." };

  // Show the agents' names in the history, not their ids.
  if ("agentId" in after) {
    const names = await db.select({ id: agents.id, name: agents.fullName }).from(agents);
    const name = (aid: unknown) => names.find((n) => n.id === aid)?.name ?? null;
    before.agent = name(before.agentId);
    after.agent = name(after.agentId);
    delete before.agentId;
    delete after.agentId;
  }

  await db.transaction(async (tx) => {
    await tx.update(inquiries).set(next).where(eq(inquiries.id, id));
    if (Object.keys(after).length) {
      await tx.insert(auditLogs).values({
        actorId: ctx.userId,
        action: "inquiry.updated",
        entity: "inquiry",
        entityId: id,
        before,
        after,
      });
    }
    if (d.note) {
      await tx.insert(auditLogs).values({
        actorId: ctx.userId,
        action: "inquiry.noted",
        entity: "inquiry",
        entityId: id,
        after: { note: d.note },
      });
    }
  });

  const message =
    status !== was.status ? `Saved. ${d.clientName} is now ${INQUIRY_STATUS_LABEL[status].toLowerCase()}.` : "Saved.";
  return { ok: true, id, message };
}
