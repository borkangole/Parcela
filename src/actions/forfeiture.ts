"use server";

// Taking a lot back from a buyer who stopped paying: the 3 notices, then forfeiting. Admins only.
// The owner's rule (Dec 2026): never without 3 notices, and never automatically. Each step checks
// where the contract stands again on the server, so no one can skip ahead.
import { and, eq, inArray, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { auditLogs, contracts, forfeitureNotices, inquiries, lots, payments, projects } from "@/db/schema";
import { syncCommission } from "@/lib/commission-sync";
import { withDefaults } from "@/lib/contract-defaults";
import { formatDay, formatDayWithYear, todayInManila } from "@/lib/dates";
import { brokeUniqueRule } from "@/lib/db-errors";
import { formatPesoExact } from "@/lib/format";
import { nextStepOn, NOTICE_DELIVERIES, ORDINAL, paidTwoYears } from "@/lib/notices";
import { getContract } from "@/lib/queries/contracts";
import { requirePermission } from "@/lib/session";

export type ForfeitureResult = { ok: true; message: string; noticeId?: string } | { ok: false; error: string };

const pesoString = (c: number) => (c / 100).toFixed(2);
const NOT_BEHIND = "This contract isn't lapsed or in default any more, so no notice is needed.";
const CHECK_PAYMENT = "A payment is waiting to be verified. Check it first: it may settle this.";

function refresh(id: string) {
  for (const p of ["/contracts", "/buyers", "/lots", "/inquiries", "/dashboard", "/agent", "/agent/lots", "/agents", "/commissions"]) {
    revalidatePath(p);
  }
  revalidatePath(`/contracts/${id}`);
}

// ─────────────────────────── Send a notice ───────────────────────────

export async function sendNotice(raw: unknown): Promise<ForfeitureResult> {
  const me = await requirePermission({ contract: ["cancel"] });
  const parsed = z
    .object({ id: z.string(), number: z.union([z.literal(1), z.literal(2), z.literal(3)]), delivery: z.enum(NOTICE_DELIVERIES) })
    .safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Pick how the notice is sent." };
  const { id, number, delivery } = parsed.data;

  const c = await getContract(id);
  if (!c) return { ok: false, error: "That contract no longer exists." };
  const f = c.forfeiture;
  if (!f) return { ok: false, error: NOT_BEHIND };
  if (f.next !== number) return { ok: false, error: `The ${ORDINAL[number]} notice was already sent. Reload the page.` };
  if (!f.ready) return { ok: false, error: `The ${ORDINAL[number]} notice can go out from ${formatDay(f.nextOn)}.` };
  if (c.pending > 0) return { ok: false, error: CHECK_PAYMENT };

  const [site] = await db
    .select({ saved: projects.contractDefaults, slug: projects.slug })
    .from(projects)
    .innerJoin(lots, eq(lots.projectId, projects.id))
    .where(eq(lots.id, c.lot.id));
  const today = todayInManila();
  const nextOn = nextStepOn(number, today, f.sent[0]?.issuedOn ?? today, withDefaults(site?.saved, site?.slug));

  try {
    const noticeId = await db.transaction(async (tx) => {
      const [n] = await tx
        .insert(forfeitureNotices)
        .values({
          contractId: id,
          number,
          reason: f.reason,
          since: f.since,
          amountDue: pesoString(f.amount),
          missedPayments: f.missed,
          issuedOn: today,
          nextOn,
          delivery,
          issuedById: me.id,
        })
        .returning({ id: forfeitureNotices.id });
      await tx.insert(auditLogs).values({
        actorId: me.id,
        action: "contract.notice_sent",
        entity: "contract",
        entityId: id,
        after: { number, reason: f.reason, amount: pesoString(f.amount), delivery, nextOn },
      });
      return n.id;
    });
    refresh(id);
    return { ok: true, noticeId, message: `${ORDINAL[number]} notice saved. Print the letter and send it today.` };
  } catch (err) {
    if (brokeUniqueRule(err, "forfeiture_notices_once")) {
      return { ok: false, error: `The ${ORDINAL[number]} notice was just sent by someone else.` };
    }
    throw err;
  }
}

// ─────────────────────────── Withdraw a notice ───────────────────────────

/** A notice recorded by mistake, or that never went out. Only the latest one; it stays in the history. */
export async function withdrawNotice(raw: unknown): Promise<ForfeitureResult> {
  const me = await requirePermission({ contract: ["cancel"] });
  const parsed = z
    .object({ id: z.string(), noticeId: z.string(), reason: z.string().trim().min(5, "Say why it's withdrawn.").max(500) })
    .safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Say why it's withdrawn." };
  const { id, noticeId, reason } = parsed.data;

  const c = await getContract(id);
  const last = c?.forfeiture?.sent.at(-1);
  if (!last || last.id !== noticeId) return { ok: false, error: "Only the latest notice can be withdrawn. Reload the page." };

  const done = await db.transaction(async (tx) => {
    const gone = await tx
      .update(forfeitureNotices)
      .set({ withdrawnAt: new Date(), withdrawnById: me.id })
      .where(and(eq(forfeitureNotices.id, noticeId), isNull(forfeitureNotices.withdrawnAt)))
      .returning({ id: forfeitureNotices.id });
    if (gone.length === 0) return false;
    await tx.insert(auditLogs).values({
      actorId: me.id,
      action: "contract.notice_withdrawn",
      entity: "contract",
      entityId: id,
      before: { number: last.number, issuedOn: last.issuedOn },
      after: { reason },
    });
    return true;
  });
  if (!done) return { ok: false, error: "That notice was already withdrawn." };
  refresh(id);
  return { ok: true, message: `${ORDINAL[last.number]} notice withdrawn.` };
}

// ─────────────────────────── Forfeit ───────────────────────────

/** After the 3rd notice runs out: the contract ends, the payments are kept and the lot is for sale again. */
export async function forfeitContract(raw: unknown): Promise<ForfeitureResult> {
  const me = await requirePermission({ contract: ["cancel"] });
  const parsed = z.object({ id: z.string() }).safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Pick a contract." };
  const { id } = parsed.data;

  const c = await getContract(id);
  if (!c) return { ok: false, error: "That contract no longer exists." };
  const f = c.forfeiture;
  if (!f) return { ok: false, error: "This contract isn't lapsed or in default any more, so it can't be forfeited." };
  if (f.next !== "FORFEIT") return { ok: false, error: `The ${ORDINAL[f.next]} notice has to go out first.` };
  if (!f.ready) return { ok: false, error: `The buyer still has time to pay. It can be forfeited from ${formatDay(f.nextOn)}.` };
  if (c.pending > 0) return { ok: false, error: CHECK_PAYMENT };
  if (f.reason === "PAYMENTS_MISSED" && paidTwoYears(c.schedule, c.paid, c.monthly)) {
    return {
      ok: false,
      error: "This buyer has paid two years of installments, so the Maceda Law (RA 6552) gives part of it back. Use Cancel contract and enter the refund.",
    };
  }

  const dates = f.sent.map((n) => formatDayWithYear(n.issuedOn)).join("; ");
  const reason =
    f.reason === "RESERVATION_LAPSED"
      ? `Forfeited: the reservation lapsed ${formatDayWithYear(f.since)}. Notices sent ${dates}.`
      : `Forfeited: in default, with payments missed since ${formatDayWithYear(f.since)}. Notices sent ${dates}.`;

  const problem = await db.transaction(async (tx) => {
    // Locked and checked once more: a payment may have come in since the page was opened.
    const [now] = await tx.select().from(contracts).where(eq(contracts.id, id)).for("update");
    if (!now || now.status !== c.status) return "This contract just changed. Reload the page.";
    const paidNow = await tx
      .select({ amount: payments.amount, verifiedAt: payments.verifiedAt })
      .from(payments)
      .where(and(eq(payments.contractId, id), isNull(payments.voidedAt)));
    if (paidNow.some((p) => !p.verifiedAt)) return CHECK_PAYMENT;
    if (paidNow.reduce((s, p) => s + Math.round(Number(p.amount) * 100), 0) !== c.paid) {
      return "A payment was just verified on this contract. Reload the page.";
    }

    await tx
      .update(contracts)
      .set({ status: "CANCELLED", forfeited: true, cancelledAt: new Date(), cancelledById: me.id, cancelReason: reason, refundAmount: null })
      .where(eq(contracts.id, id));
    await tx
      .update(lots)
      .set({ status: "AVAILABLE" })
      .where(and(eq(lots.id, now.lotId), inArray(lots.status, ["RESERVED", "SOLD"])));
    if (now.inquiryId) {
      await tx
        .update(inquiries)
        .set({ status: "LOST", followUpOn: null, notes: `Contract ${c.contractNo} forfeited after 3 notices.` })
        .where(and(eq(inquiries.id, now.inquiryId), eq(inquiries.status, "RESERVED")));
    }
    await tx.insert(auditLogs).values([
      {
        actorId: me.id,
        action: "contract.forfeited",
        entity: "contract",
        entityId: id,
        before: { status: c.status },
        after: { status: "CANCELLED", reason, kept: pesoString(c.paid) },
      },
      {
        actorId: me.id,
        action: "lot.contract_cancelled",
        entity: "lot",
        entityId: now.lotId,
        after: { status: "AVAILABLE", contract: c.contractNo, forfeited: true },
      },
    ]);
    await syncCommission(tx, id, me.id);
    return null;
  });
  if (problem) return { ok: false, error: problem };
  refresh(id);
  return {
    ok: true,
    message: `${c.contractNo} is forfeited${c.paid > 0 ? `, ${formatPesoExact(c.paid / 100)} kept` : ""}. Lot ${c.lot.code} is available again.`,
  };
}
