"use server";

// Deleting records the office made by mistake: an inquiry, a buyer, an agent, a contract.
//
// Only records with no money or sales history can be deleted. Anything with history keeps it, so
// receipts, commissions and the audit trail stay right: those get a clear reason instead, and the
// way to retire them (cancel the contract, deactivate the agent). Each delete is logged with a
// copy of what was deleted, so the History page still shows it. Admins only.
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { user } from "@/db/auth-schema";
import {
  agentProjects,
  agents,
  auditLogs,
  buyers,
  commissions,
  contractBuyers,
  contracts,
  events,
  inquiries,
  installments,
  lots,
  paymentProofs,
  payments,
  reservationReports,
} from "@/db/schema";
import { contractDeleteBlock } from "@/lib/deletes";
import { requirePermission } from "@/lib/session";

export type DeleteResult = { ok: true; message: string } | { ok: false; error: string };

const Id = z.object({ id: z.string().min(1) });

function refresh() {
  for (const p of [
    "/inquiries",
    "/buyers",
    "/agents",
    "/contracts",
    "/lots",
    "/dashboard",
    "/calendar",
    "/commissions",
    "/payments",
    "/agent",
    "/agent/lots",
  ]) {
    revalidatePath(p);
  }
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ─────────────────────────── Inquiry ───────────────────────────

/** An inquiry that never became a sale. One with a contract is part of that sale's story. */
export async function deleteInquiry(raw: unknown): Promise<DeleteResult> {
  const me = await requirePermission({ inquiry: ["manage"], agent: ["manage"] });
  const parsed = Id.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Reload the page and try again." };
  const { id } = parsed.data;

  const [inq] = await db.select().from(inquiries).where(eq(inquiries.id, id));
  if (!inq) return { ok: false, error: "That inquiry was already deleted." };
  const [sale] = await db
    .select({ no: contracts.contractNo })
    .from(contracts)
    .where(eq(contracts.inquiryId, id))
    .limit(1);
  if (sale)
    return { ok: false, error: `It became contract ${sale.no}, so it stays with that sale. Mark it Lost instead.` };
  const [waiting] = await db
    .select({ id: reservationReports.id })
    .from(reservationReports)
    .where(and(eq(reservationReports.inquiryId, id), eq(reservationReports.status, "PENDING")))
    .limit(1);
  if (waiting)
    return { ok: false, error: "Its agent reported a reservation that's still waiting. Confirm or reject that first." };

  await db.transaction(async (tx) => {
    // Calendar events and old (answered) reports keep their own details; they just lose the link.
    await tx.update(events).set({ inquiryId: null }).where(eq(events.inquiryId, id));
    await tx.update(reservationReports).set({ inquiryId: null }).where(eq(reservationReports.inquiryId, id));
    await tx.delete(inquiries).where(eq(inquiries.id, id));
    await tx.insert(auditLogs).values({
      actorId: me.id,
      action: "inquiry.deleted",
      entity: "inquiry",
      entityId: id,
      before: { clientName: inq.clientName, phone: inq.phone, status: inq.status, notes: inq.notes },
    });
  });
  refresh();
  return { ok: true, message: `${inq.clientName}'s inquiry is deleted.` };
}

// ─────────────────────────── Buyer ───────────────────────────

/** A buyer on no contract, even a cancelled one (a cancelled sale still names its buyer). */
export async function deleteBuyer(raw: unknown): Promise<DeleteResult> {
  const me = await requirePermission({ buyer: ["manage"], agent: ["manage"] });
  const parsed = Id.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Reload the page and try again." };
  const { id } = parsed.data;

  const [b] = await db.select().from(buyers).where(eq(buyers.id, id));
  if (!b) return { ok: false, error: "That buyer was already deleted." };
  const main = await db.select({ no: contracts.contractNo }).from(contracts).where(eq(contracts.buyerId, id));
  const co = await db
    .select({ no: contracts.contractNo })
    .from(contractBuyers)
    .innerJoin(contracts, eq(contracts.id, contractBuyers.contractId))
    .where(eq(contractBuyers.buyerId, id));
  const on = [...new Set([...main, ...co].map((r) => r.no))];
  if (on.length) {
    return {
      ok: false,
      error: `${b.fullName} is on ${on.length === 1 ? `contract ${on[0]}` : `contracts ${on.join(", ")}`}, so the record stays. Edit the details instead.`,
    };
  }

  await db.transaction(async (tx) => {
    await tx.delete(buyers).where(eq(buyers.id, id));
    await tx.insert(auditLogs).values({
      actorId: me.id,
      action: "buyer.deleted",
      entity: "buyer",
      entityId: id,
      before: { fullName: b.fullName, phone: b.phone, email: b.email, address: b.address },
    });
  });
  refresh();
  return { ok: true, message: `${b.fullName} is deleted.` };
}

// ─────────────────────────── Agent ───────────────────────────

/** An agent with no clients, sales, reports or commissions (added by mistake, or never started). */
export async function deleteAgent(raw: unknown): Promise<DeleteResult> {
  const me = await requirePermission({ agent: ["manage"], user: ["delete"] });
  const parsed = Id.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Reload the page and try again." };
  const { id } = parsed.data;

  const [a] = await db.select().from(agents).where(eq(agents.id, id));
  if (!a) return { ok: false, error: "That agent was already deleted." };

  const count = async (q: Promise<{ n: number }[]>) => (await q)[0]?.n ?? 0;
  const n = sql<number>`count(*)::int`;
  const [sales, clients, reports, pays, team] = await Promise.all([
    count(db.select({ n }).from(contracts).where(eq(contracts.agentId, id))),
    count(db.select({ n }).from(inquiries).where(eq(inquiries.agentId, id))),
    count(db.select({ n }).from(reservationReports).where(eq(reservationReports.agentId, id))),
    count(db.select({ n }).from(commissions).where(eq(commissions.agentId, id))),
    count(db.select({ n }).from(agents).where(eq(agents.leadAgentId, id))),
  ]);
  const history = [
    sales && plural(sales, "sale"),
    clients && plural(clients, "inquiry", "inquiries"),
    reports && plural(reports, "reported reservation"),
    pays && plural(pays, "commission"),
  ].filter(Boolean);
  if (history.length) {
    return {
      ok: false,
      error: `${a.fullName} has ${history.join(", ")}, so the record stays. Deactivate them instead: they can't sign in, and their history is kept.`,
    };
  }
  if (team)
    return {
      ok: false,
      error: `${a.fullName} is the lead agent of ${plural(team, "agent")}. Give them another lead first.`,
    };

  await db.transaction(async (tx) => {
    await tx.delete(agentProjects).where(eq(agentProjects.agentId, id));
    // Their calendar visits go with them; events they added for others stay, unsigned.
    await tx.delete(events).where(eq(events.agentId, id));
    if (a.userId) await tx.update(events).set({ createdById: null }).where(eq(events.createdById, a.userId));
    await tx.delete(agents).where(eq(agents.id, id));
    // The login goes too (its sessions and password go with it).
    if (a.userId) await tx.delete(user).where(eq(user.id, a.userId));
    await tx.insert(auditLogs).values({
      actorId: me.id,
      action: "agent.deleted",
      entity: "agent",
      entityId: id,
      before: { fullName: a.fullName, email: a.email, phone: a.phone, role: a.role, hadLogin: Boolean(a.userId) },
    });
  });
  refresh();
  return { ok: true, message: `${a.fullName} is deleted${a.userId ? ", with their login" : ""}.` };
}

// ─────────────────────────── Contract ───────────────────────────

/**
 * A contract made by mistake (wrong lot, wrong buyer, typed twice), with no verified payment,
 * notice or paid commission. The lot goes back on sale; an unverified receipt on it goes too. One
 * made from an agent's report puts the report back to waiting, so the office can make it again.
 */
export async function deleteContract(raw: unknown): Promise<DeleteResult> {
  const me = await requirePermission({ contract: ["create", "cancel"] });
  const parsed = z.object({ id: z.string().min(1), confirm: z.string().trim() }).safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Reload the page and try again." };
  const { id, confirm } = parsed.data;

  const [c] = await db.select().from(contracts).where(eq(contracts.id, id));
  if (!c) return { ok: false, error: "That contract was already deleted." };
  if (confirm.toUpperCase() !== c.contractNo.toUpperCase())
    return { ok: false, error: `Type ${c.contractNo} to confirm.` };
  const block = await contractDeleteBlock(id);
  if (block) return { ok: false, error: block };
  const [lot] = await db.select({ code: lots.code, status: lots.status }).from(lots).where(eq(lots.id, c.lotId));
  const [report] = await db.select().from(reservationReports).where(eq(reservationReports.contractId, id));

  await db.transaction(async (tx) => {
    const pays = await tx.select({ id: payments.id }).from(payments).where(eq(payments.contractId, id));
    if (pays.length) {
      const ids = pays.map((p) => p.id);
      // An agent's photo stays with their report; a photo added by the office goes with its payment.
      await tx
        .update(paymentProofs)
        .set({ paymentId: null })
        .where(and(inArray(paymentProofs.paymentId, ids), isNotNull(paymentProofs.reportId)));
      await tx.delete(paymentProofs).where(inArray(paymentProofs.paymentId, ids));
      await tx.delete(payments).where(inArray(payments.id, ids));
    }
    await tx.delete(installments).where(eq(installments.contractId, id));
    await tx.delete(commissions).where(eq(commissions.contractId, id));
    await tx.delete(contractBuyers).where(eq(contractBuyers.contractId, id));
    await tx.update(events).set({ contractId: null }).where(eq(events.contractId, id));
    if (report) {
      // Back to waiting: the lot stays held for the agent's buyer, and the office makes it again.
      await tx
        .update(reservationReports)
        .set({ status: "PENDING", contractId: null, decidedById: null, decidedAt: null })
        .where(eq(reservationReports.id, report.id));
    }
    if (c.inquiryId) {
      await tx
        .update(inquiries)
        .set({ status: "FOLLOWING_UP" })
        .where(and(eq(inquiries.id, c.inquiryId), eq(inquiries.status, "RESERVED")));
    }
    await tx.delete(contracts).where(eq(contracts.id, id));
    // The lot: free again, unless a report still holds it or another contract has it.
    if (c.status !== "CANCELLED" && !report) {
      await tx
        .update(lots)
        .set({ status: "AVAILABLE" })
        .where(and(eq(lots.id, c.lotId), inArray(lots.status, ["RESERVED", "SOLD"])));
    }
    await tx.insert(auditLogs).values([
      {
        actorId: me.id,
        action: "contract.deleted",
        entity: "contract",
        entityId: id,
        before: { contractNo: c.contractNo, lot: lot?.code ?? null, status: c.status, price: c.totalPrice },
      },
      ...(c.status !== "CANCELLED" && !report
        ? [
            {
              actorId: me.id,
              action: "lot.contract_deleted",
              entity: "lot",
              entityId: c.lotId,
              after: { status: "AVAILABLE", contract: c.contractNo },
            },
          ]
        : []),
    ]);
  });
  refresh();
  revalidatePath(`/contracts/${id}`);
  const where = report
    ? ` The agent's report is waiting again, so you can make it once more.`
    : c.status !== "CANCELLED"
      ? ` Lot ${lot?.code} is available again.`
      : "";
  return { ok: true, message: `${c.contractNo} is deleted.${where}` };
}
