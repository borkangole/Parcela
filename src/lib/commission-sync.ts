// Keeps each sale's commissions in step with the sale. Server only; runs inside the same
// database transaction as the change that triggered it (a payment verified or voided,
// a contract made or cancelled), so the two can never disagree.
//
// A sale can earn two commissions: the selling agent's, and their lead agent's override
// when the selling agent is on a team. Both are made together, when the sale is, with the
// rates and the lead frozen then: a later change of rate or team doesn't touch past sales.
//
//   sale made with an agent      → commission(s) created, "not earned yet"
//   the rule's condition is met  → "ready to pay"
//   a payment is voided          → back to "not earned yet" (unless already paid out)
//   sale cancelled               → cancelled (a commission already paid out is flagged instead)
import "server-only";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { agents, auditLogs, commissionRules, commissions, contracts, installments, payments } from "@/db/schema";
import { DEFAULT_COMMISSION } from "@/data/terms";
import { amountNeeded } from "@/lib/commissions";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const cents = (s: string | null) => Math.round(Number(s ?? 0) * 100);

/** The company's default commission rule; created from DEFAULT_COMMISSION the first time. */
export async function defaultRule(tx: Tx | typeof db = db) {
  const [rule] = await tx.select().from(commissionRules).where(eq(commissionRules.isDefault, true)).limit(1);
  if (rule) return rule;
  const [created] = await tx
    .insert(commissionRules)
    .values({
      name: DEFAULT_COMMISSION.name,
      rate: DEFAULT_COMMISSION.rate.toFixed(2),
      leadRate: DEFAULT_COMMISSION.leadRate.toFixed(2),
      basis: "CONTRACT_PRICE",
      trigger: DEFAULT_COMMISSION.trigger,
      isDefault: true,
    })
    .onConflictDoNothing()
    .returning();
  return created ?? (await tx.select().from(commissionRules).where(eq(commissionRules.isDefault, true)).limit(1))[0];
}

type NewCommission = { agentId: string; role: "SELLING" | "LEAD"; rate: number; own: boolean };

/**
 * Who earns what on a new sale by this agent. The seller gets their own rate, or the
 * standard one. A lead agent selling directly gets the standard selling rate: their own
 * rate is their override on their team. A selling agent's lead gets their override too.
 */
export async function commissionsFor(tx: Tx | typeof db, sellerId: string, rule: typeof commissionRules.$inferSelect) {
  const [seller] = await tx.select().from(agents).where(eq(agents.id, sellerId));
  if (!seller) return [];
  const sellingOwn = seller.role === "SELLING" && seller.commissionRate != null;
  const out: NewCommission[] = [
    { agentId: seller.id, role: "SELLING", rate: sellingOwn ? Number(seller.commissionRate) : Number(rule.rate), own: sellingOwn },
  ];
  if (seller.role === "SELLING" && seller.leadAgentId) {
    const [lead] = await tx.select().from(agents).where(eq(agents.id, seller.leadAgentId));
    if (lead && lead.role === "LEAD" && lead.active) {
      const leadOwn = lead.commissionRate != null;
      const rate = leadOwn ? Number(lead.commissionRate) : Number(rule.leadRate ?? DEFAULT_COMMISSION.leadRate);
      if (rate > 0) out.push({ agentId: lead.id, role: "LEAD", rate, own: leadOwn });
    }
  }
  return out;
}

export async function syncCommission(tx: Tx, contractId: string, actorId: string | null) {
  const [c] = await tx.select().from(contracts).where(eq(contracts.id, contractId));
  if (!c || !c.agentId) return;

  let rows = await tx.select().from(commissions).where(eq(commissions.contractId, contractId));
  const rule = await defaultRule(tx);

  // A new sale with an agent: work out the commissions now and freeze the rates.
  if (!rows.length) {
    if (c.status === "CANCELLED") return;
    for (const n of await commissionsFor(tx, c.agentId, rule)) {
      const amount = Math.round((cents(c.totalPrice) * n.rate) / 100);
      const [made] = await tx
        .insert(commissions)
        .values({
          contractId,
          agentId: n.agentId,
          role: n.role,
          ruleId: n.own ? null : rule.id,
          rate: n.rate.toFixed(2),
          basis: "CONTRACT_PRICE",
          amount: (amount / 100).toFixed(2),
          status: "PENDING",
        })
        .onConflictDoNothing()
        .returning();
      if (!made) continue; // someone else made it a moment ago
      await tx.insert(auditLogs).values({
        actorId,
        action: "commission.created",
        entity: "commission",
        entityId: made.id,
        after: { contract: c.contractNo, role: n.role, rate: n.rate.toFixed(2), amount: (amount / 100).toFixed(2) },
      });
    }
    rows = await tx.select().from(commissions).where(eq(commissions.contractId, contractId));
  }

  const open = rows.filter((r) => r.status !== "PAID"); // paid out: nothing moves it automatically
  if (!open.length) return;

  let next: "PENDING" | "ELIGIBLE" | "CANCELLED";
  if (c.status === "CANCELLED") {
    next = "CANCELLED";
  } else {
    const lines = await tx.select().from(installments).where(eq(installments.contractId, contractId));
    const [{ paid }] = await tx
      .select({ paid: sql<string>`coalesce(sum(${payments.amount}), 0)` })
      .from(payments)
      .where(and(eq(payments.contractId, contractId), isNotNull(payments.verifiedAt), isNull(payments.voidedAt)));
    const paidC = cents(paid);
    const needed = amountNeeded(
      { trigger: rule.trigger, triggerPercent: rule.triggerPercent === null ? null : Number(rule.triggerPercent) },
      { price: cents(c.totalPrice), lines: lines.map((l) => ({ kind: l.kind, amount: cents(l.amountDue) })) },
    );
    next = paidC >= needed ? "ELIGIBLE" : "PENDING";
  }

  for (const commission of open) {
    if (next === commission.status) continue;
    await tx
      .update(commissions)
      .set({ status: next, eligibleAt: next === "ELIGIBLE" ? new Date() : null })
      .where(eq(commissions.id, commission.id));
    await tx.insert(auditLogs).values({
      actorId,
      action: "commission.status_changed",
      entity: "commission",
      entityId: commission.id,
      before: { status: commission.status },
      after: { status: next, contract: c.contractNo },
    });
  }
}

/** Bring every sale's commission up to date (for older sales, or after the rule changes). */
export async function syncAllCommissions(actorId: string | null) {
  const rows = await db.select({ id: contracts.id }).from(contracts).where(isNotNull(contracts.agentId));
  for (const r of rows) {
    await db.transaction((tx) => syncCommission(tx, r.id, actorId));
  }
}

/** Sales with an agent but no commission yet (made before commissions existed): add theirs. */
export async function backfillCommissions() {
  const missing = await db
    .select({ id: contracts.id })
    .from(contracts)
    .leftJoin(commissions, eq(commissions.contractId, contracts.id))
    .where(and(isNotNull(contracts.agentId), isNull(commissions.id)));
  for (const r of missing) {
    await db.transaction((tx) => syncCommission(tx, r.id, null));
  }
  return missing.length;
}
