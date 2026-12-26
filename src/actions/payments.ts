"use server";

// Recording, verifying and voiding payments. Admins only; all of it is logged.
//
// A recorded payment doesn't count until it's verified (someone checked the money really
// arrived). Verifying or voiding can move the contract along or back:
//   reservation fee and first down payment covered → contract "Paying", lot Sold
//   everything covered         → contract "Fully paid"
// Payments are never deleted, only voided with a reason.
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { auditLogs, contracts, installments, lots, payments } from "@/db/schema";
import { amountToStart, statusFromPaid } from "@/lib/contracts";
import { dateToDay, dayToDate, todayInManila } from "@/lib/dates";
import { syncCommission } from "@/lib/commission-sync";
import { brokeUniqueRule } from "@/lib/db-errors";
import { toCentavos } from "@/lib/money";
import { requirePermission } from "@/lib/session";
import { attachProof } from "@/lib/proofs";

export type PaymentResult = { ok: true; message: string; paymentId?: string } | { ok: false; error: string };

const METHODS = ["CASH", "BANK_TRANSFER", "GCASH", "CHECK", "OTHER"] as const;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const cents = (s: string | null) => Math.round(Number(s ?? 0) * 100);
const pesoString = (c: number) => (c / 100).toFixed(2);

function refresh(contractId: string) {
  for (const p of ["/payments", "/contracts", "/dashboard", "/lots", "/buyers", "/agent", "/agent/lots", "/commissions"]) revalidatePath(p);
  revalidatePath(`/contracts/${contractId}`);
}

/** What the contract's status should be, given its verified payments. Updates it and the lot. */
async function syncContract(tx: Tx, contractId: string, actorId: string) {
  const [c] = await tx.select().from(contracts).where(eq(contracts.id, contractId));
  if (!c || c.status === "CANCELLED") return null;

  const lines = await tx.select().from(installments).where(eq(installments.contractId, contractId));
  const total = lines.reduce((s, l) => s + cents(l.amountDue), 0);
  const toStart = amountToStart(lines.map((l) => ({ kind: l.kind, dueOn: dateToDay(l.dueDate), amount: cents(l.amountDue) })));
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

const statusNote = (s: string | null) =>
  s === "ACTIVE"
    ? " The down payment has started: the contract is Paying and the lot is Sold."
    : s === "COMPLETED"
      ? " That's everything: the contract is fully paid."
      : s === "RESERVED"
        ? " The first down payment is no longer covered, so the lot is back to Reserved."
        : "";

// ─────────────────────────── Record ───────────────────────────

const Record = z.object({
  contractId: z.string().min(1, "Pick a contract."),
  amount: z.string(),
  paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the date it was paid."),
  method: z.enum(METHODS),
  referenceNo: z.string().trim().max(80),
  receiptNo: z.string().trim().min(1, "Enter the official receipt number.").max(40),
  notes: z.string().trim().max(500),
  verifyNow: z.boolean(),
  // A photo or PDF of the payment, uploaded first (POST /api/proofs).
  proofId: z.string().max(40).optional(),
});

export async function recordPayment(raw: unknown): Promise<PaymentResult> {
  const user = await requirePermission({ payment: ["record"] });
  const parsed = Record.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const d = parsed.data;

  const amount = toCentavos(d.amount);
  if (amount === null || amount <= BigInt(0)) return { ok: false, error: "Enter the amount paid, like 18600 or 18,600.01." };
  if (d.paidOn > todayInManila()) return { ok: false, error: "The payment date can't be in the future." };
  if (d.method !== "CASH" && !d.referenceNo) {
    return { ok: false, error: "Add the reference number from the bank, GCash or check." };
  }
  if (d.verifyNow) await requirePermission({ payment: ["verify"] });

  const [c] = await db.select().from(contracts).where(eq(contracts.id, d.contractId));
  if (!c) return { ok: false, error: "That contract no longer exists." };
  if (c.status === "CANCELLED") return { ok: false, error: "This contract is cancelled." };
  if (c.status === "COMPLETED") return { ok: false, error: "This contract is already fully paid." };

  // No paying more than what's left, counting payments still waiting to be verified.
  const lines = await db.select({ amountDue: installments.amountDue }).from(installments).where(eq(installments.contractId, c.id));
  const total = lines.reduce((s, l) => s + cents(l.amountDue), 0);
  const [{ counted }] = await db
    .select({ counted: sql<string>`coalesce(sum(${payments.amount}), 0)` })
    .from(payments)
    .where(and(eq(payments.contractId, c.id), isNull(payments.voidedAt)));
  const left = total - cents(counted);
  if (Number(amount) > left) {
    return {
      ok: false,
      error: `That's more than what's left (₱${(left / 100).toLocaleString("en-PH", { minimumFractionDigits: 2 })}, counting payments waiting to be verified).`,
    };
  }

  try {
    const { changed, paymentId } = await db.transaction(async (tx) => {
      const now = new Date();
      const [p] = await tx
        .insert(payments)
        .values({
          contractId: c.id,
          receiptNo: d.receiptNo,
          amount: pesoString(Number(amount)),
          method: d.method,
          referenceNo: d.referenceNo || null,
          // Noon in Manila, so the day never shifts whatever the time zone.
          paidAt: new Date(dayToDate(d.paidOn).getTime() + 12 * 3600_000),
          notes: d.notes || null,
          recordedById: user.id,
          ...(d.verifyNow ? { verifiedAt: now, verifiedById: user.id } : {}),
        })
        .returning({ id: payments.id });
      await attachProof(tx, d.proofId, user.id, { paymentId: p.id });
      await tx.insert(auditLogs).values({
        actorId: user.id,
        action: d.verifyNow ? "payment.recorded_verified" : "payment.recorded",
        entity: "contract",
        entityId: c.id,
        after: { paymentId: p.id, receiptNo: d.receiptNo, amount: pesoString(Number(amount)), method: d.method },
      });
      if (!d.verifyNow) return { changed: null, paymentId: p.id };
      const moved = await syncContract(tx, c.id, user.id);
      await syncCommission(tx, c.id, user.id);
      return { changed: moved, paymentId: p.id };
    });
    refresh(c.id);
    return {
      ok: true,
      paymentId,
      message: d.verifyNow
        ? `Receipt ${d.receiptNo} recorded and verified.${statusNote(changed)}`
        : `Receipt ${d.receiptNo} recorded. It counts once it's verified.`,
    };
  } catch (err) {
    if (brokeUniqueRule(err, "payments_receipt_no_unique")) {
      return { ok: false, error: `Receipt ${d.receiptNo} is already recorded. Check the number on the receipt.` };
    }
    throw err;
  }
}

// ─────────────────────────── Verify ───────────────────────────

export async function verifyPayment(raw: unknown): Promise<PaymentResult> {
  const user = await requirePermission({ payment: ["verify"] });
  const parsed = z.object({ id: z.string().min(1) }).safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Reload the page and try again." };

  const [p] = await db.select().from(payments).where(eq(payments.id, parsed.data.id));
  if (!p) return { ok: false, error: "That payment no longer exists." };
  if (p.voidedAt) return { ok: false, error: "This payment was voided." };
  if (p.verifiedAt) return { ok: true, message: "Already verified." };

  const changed = await db.transaction(async (tx) => {
    const done = await tx
      .update(payments)
      .set({ verifiedAt: new Date(), verifiedById: user.id })
      .where(and(eq(payments.id, p.id), isNull(payments.verifiedAt), isNull(payments.voidedAt)))
      .returning({ id: payments.id });
    if (done.length === 0) return "SKIP";
    await tx.insert(auditLogs).values({
      actorId: user.id,
      action: "payment.verified",
      entity: "contract",
      entityId: p.contractId,
      after: { paymentId: p.id, receiptNo: p.receiptNo, amount: p.amount },
    });
    const moved = await syncContract(tx, p.contractId, user.id);
    await syncCommission(tx, p.contractId, user.id);
    return moved;
  });
  if (changed === "SKIP") return { ok: true, message: "Already verified." };
  refresh(p.contractId);
  return { ok: true, message: `Receipt ${p.receiptNo} verified.${statusNote(changed)}` };
}

// ─────────────────────────── Void ───────────────────────────

export async function voidPayment(raw: unknown): Promise<PaymentResult> {
  const user = await requirePermission({ payment: ["void"] });
  const parsed = z
    .object({ id: z.string().min(1), reason: z.string().trim().min(5, "Say why it's voided.").max(500) })
    .safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const { id, reason } = parsed.data;

  const [p] = await db.select().from(payments).where(eq(payments.id, id));
  if (!p) return { ok: false, error: "That payment no longer exists." };
  if (p.voidedAt) return { ok: true, message: "Already voided." };

  const changed = await db.transaction(async (tx) => {
    await tx
      .update(payments)
      .set({ voidedAt: new Date(), voidedById: user.id, voidReason: reason })
      .where(and(eq(payments.id, id), isNull(payments.voidedAt)));
    await tx.insert(auditLogs).values({
      actorId: user.id,
      action: "payment.voided",
      entity: "contract",
      entityId: p.contractId,
      after: { paymentId: p.id, receiptNo: p.receiptNo, amount: p.amount, reason },
    });
    if (!p.verifiedAt) return null;
    const moved = await syncContract(tx, p.contractId, user.id);
    await syncCommission(tx, p.contractId, user.id);
    return moved;
  });
  refresh(p.contractId);
  return { ok: true, message: `Receipt ${p.receiptNo} voided. It no longer counts.${statusNote(changed)}` };
}
