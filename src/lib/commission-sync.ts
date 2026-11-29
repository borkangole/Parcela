// Keeps each sale's commission in step with the sale. Server only; runs inside the same
// database transaction as the change that triggered it (a payment verified or voided,
// a contract made or cancelled), so the two can never disagree.
//
//   sale made with an agent      → commission created, "not earned yet"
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
      basis: "CONTRACT_PRICE",
      trigger: DEFAULT_COMMISSION.trigger,
      isDefault: true,
    })
    .onConflictDoNothing()
    .returning();
  return created ?? (await tx.select().from(commissionRules).where(eq(commissionRules.isDefault, true)).limit(1))[0];
}

export async function syncCommission(tx: Tx, contractId: string, actorId: string | null) {
  const [c] = await tx.select().from(contracts).where(eq(contracts.id, contractId));
  if (!c || !c.agentId) return;

  let [commission] = await tx.select().from(commissions).where(eq(commissions.contractId, contractId));
  const rule = await defaultRule(tx);

  // A new sale with an agent: work out the commission now and freeze the rate.
  if (!commission) {
    if (c.status === "CANCELLED") return;
    const [agent] = await tx.select().from(agents).where(eq(agents.id, c.agentId));
    const own = agent?.commissionRate != null; // the agent's own rate beats the standard one
    const rate = own ? Number(agent!.commissionRate) : Number(rule.rate);
    const amount = Math.round((cents(c.totalPrice) * rate) / 100);
    [commission] = await tx
      .insert(commissions)
      .values({
        contractId,
        agentId: c.agentId,
        ruleId: own ? null : rule.id,
        rate: rate.toFixed(2),
        basis: "CONTRACT_PRICE",
        amount: (amount / 100).toFixed(2),
        status: "PENDING",
      })
      .onConflictDoNothing()
      .returning();
    if (!commission) return; // someone else made it a moment ago
    await tx.insert(auditLogs).values({
      actorId,
      action: "commission.created",
      entity: "commission",
      entityId: commission.id,
      after: { contract: c.contractNo, rate: rate.toFixed(2), amount: (amount / 100).toFixed(2) },
    });
  }

  if (commission.status === "PAID") return; // paid out: nothing moves it automatically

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

  if (next === commission.status) return;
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
