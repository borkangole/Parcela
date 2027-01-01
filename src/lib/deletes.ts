// What stops a record from being deleted (see actions/delete.ts). Server only.
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { commissions, forfeitureNotices, payments, reservationReports } from "@/db/schema";

/** Why a contract can't be deleted, or null. Shared with the contract page, which shows it. */
export async function contractDeleteBlock(id: string): Promise<string | null> {
  const [counted] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(payments)
    .where(and(eq(payments.contractId, id), isNotNull(payments.verifiedAt), isNull(payments.voidedAt)));
  if (counted?.n) return "It has verified payments, so it stays on record. Cancel it instead.";
  const [notice] = await db
    .select({ id: forfeitureNotices.id })
    .from(forfeitureNotices)
    .where(eq(forfeitureNotices.contractId, id))
    .limit(1);
  if (notice) return "Notices were sent to the buyer, so it stays on record. Cancel it instead.";
  const [paidOut] = await db
    .select({ id: commissions.id })
    .from(commissions)
    .where(and(eq(commissions.contractId, id), eq(commissions.status, "PAID")))
    .limit(1);
  if (paidOut) return "A commission on it was paid out, so it stays on record. Cancel it instead.";
  return null;
}

/** Was this contract made from an agent's reported reservation? (Deleting it puts the report back.) */
export async function contractFromReport(id: string): Promise<boolean> {
  const [r] = await db
    .select({ id: reservationReports.id })
    .from(reservationReports)
    .where(eq(reservationReports.contractId, id))
    .limit(1);
  return Boolean(r);
}
