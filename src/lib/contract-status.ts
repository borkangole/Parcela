// A contract's status from its verified payments (Reserved, Paying, Fully paid), and its lot's.
// Used when a payment is recorded, verified or voided, and when a contract's terms are edited.
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { auditLogs, contracts, installments, lots, payments } from "@/db/schema";
import { amountToStart, statusFromPaid } from "@/lib/contracts";
import { dateToDay } from "@/lib/dates";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const cents = (s: string | null) => Math.round(Number(s ?? 0) * 100);

/** What the contract's status should be, given its verified payments. Updates it and the lot. */
export async function syncContract(tx: Tx, contractId: string, actorId: string) {
  const [c] = await tx.select().from(contracts).where(eq(contracts.id, contractId));
  if (!c || c.status === "CANCELLED") return null;

  const lines = await tx.select().from(installments).where(eq(installments.contractId, contractId));
  const total = lines.reduce((s, l) => s + cents(l.amountDue), 0);
  const toStart = amountToStart(
    lines.map((l) => ({ kind: l.kind, dueOn: dateToDay(l.dueDate), amount: cents(l.amountDue) })),
  );
  const [{ paid }] = await tx
    .select({ paid: sql<string>`coalesce(sum(${payments.amount}), 0)` })
    .from(payments)
    .where(and(eq(payments.contractId, contractId), isNotNull(payments.verifiedAt), isNull(payments.voidedAt)));
  const paidC = cents(paid);

  const status = statusFromPaid(paidC, total, toStart);
  if (status === c.status) return null;

  await tx.update(contracts).set({ status }).where(eq(contracts.id, contractId));
  await tx
    .update(lots)
    .set({ status: status === "RESERVED" ? "RESERVED" : "SOLD" })
    .where(eq(lots.id, c.lotId));
  await tx.insert(auditLogs).values([
    {
      actorId,
      action: "contract.status_changed",
      entity: "contract",
      entityId: contractId,
      before: { status: c.status },
      after: { status },
    },
    {
      actorId,
      action: status === "RESERVED" ? "lot.unsold" : "lot.sold",
      entity: "lot",
      entityId: c.lotId,
      after: { status: status === "RESERVED" ? "RESERVED" : "SOLD", contract: c.contractNo },
    },
  ]);
  return status;
}
