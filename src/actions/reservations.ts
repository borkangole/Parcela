"use server";

// Reservations agents report from their phones, and the office's answer.
//
// The agent collects the reservation fee, issues the official receipt and reports it here.
// The lot is held at once (first report wins), so no one else can sell it. Reports from 9 PM
// on count for the next day. The office then confirms it by making the contract (the
// contract form, started from the report) or rejects it, which puts the lot back on sale.
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { auditLogs, inquiries, lots, payments, reservationReports } from "@/db/schema";
import { CUTOFF_HOUR, CUTOFF_LABEL } from "@/data/terms";
import { addDays, formatDay, hourInManila, todayInManila } from "@/lib/dates";
import { brokeUniqueRule } from "@/lib/db-errors";
import { isOpen, normalizePhone } from "@/lib/inquiries";
import { toCentavos } from "@/lib/money";
import { emailReportDecision } from "@/lib/notify";
import { PAYMENT_METHODS } from "@/lib/payments";
import { agentWorksIn, getAgentForUser, lotAgentsReport, lotOpenToAgents } from "@/lib/queries/inquiries";
import { attachProof } from "@/lib/proofs";
import { requirePermission } from "@/lib/session";

export type ReportResult = { ok: true; message: string; id: string } | { ok: false; error: string };

const pesoString = (c: number) => (c / 100).toFixed(2);

function refresh() {
  for (const p of ["/agent", "/agent/lots", "/contracts", "/contracts/new", "/dashboard", "/lots", "/inquiries"]) revalidatePath(p);
}

/** The day a report made now counts for: today, or tomorrow from the 9 PM cut-off on. */
function countsOnNow(now = new Date()) {
  const today = todayInManila(now);
  return hourInManila(now) >= CUTOFF_HOUR ? addDays(today, 1) : today;
}

const Report = z.object({
  lotId: z.string().min(1, "Pick the lot."),
  inquiryId: z.string().optional(),
  buyerName: z.string().trim().min(2, "Enter the buyer's full name.").max(120),
  buyerPhone: z
    .string()
    .trim()
    .max(40)
    .refine((p) => p === "" || normalizePhone(p) !== null, "That phone number looks too short.")
    .transform((p) => p || null),
  receiptNo: z.string().trim().min(1, "Enter the official receipt number.").max(40),
  amount: z.string(),
  method: z.enum(PAYMENT_METHODS),
  referenceNo: z
    .string()
    .trim()
    .max(80)
    .transform((s) => s || null),
  notes: z
    .string()
    .trim()
    .max(500)
    .transform((s) => s || null),
  // A photo or PDF of the payment, uploaded first (POST /api/proofs).
  proofId: z.string().max(40).optional(),
});

/** An agent reports a reservation they collected. Holds the lot right away. */
export async function reportReservation(raw: unknown): Promise<ReportResult> {
  const user = await requirePermission({ inquiry: ["manage"] });
  const me = await getAgentForUser(user.id);
  if (!me || !me.active) return { ok: false, error: "Your login isn't linked to an active agent. Ask the office to check." };

  const parsed = Report.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form and try again." };
  const d = parsed.data;
  const amount = toCentavos(d.amount);
  if (amount === null || amount <= BigInt(0)) return { ok: false, error: "Enter the amount you collected, like 20000." };
  if (d.method !== "CASH" && !d.referenceNo) return { ok: false, error: "Enter the reference number of the transfer or check." };

  const [lot] = await db.select().from(lots).where(eq(lots.id, d.lotId));
  if (!lot || lot.type !== "SALEABLE") return { ok: false, error: "That lot can't be sold. Reload and pick again." };
  if (!(await agentWorksIn(me.id, lot.id)) || !(await lotOpenToAgents(lot.id))) {
    return { ok: false, error: "You don't sell in that subdivision. Pick another lot." };
  }
  if (!(await lotAgentsReport(lot.id))) {
    return { ok: false, error: "The office reserves lots here. Add an inquiry and tell the office when the buyer pays." };
  }

  if (d.inquiryId) {
    const [inq] = await db.select().from(inquiries).where(eq(inquiries.id, d.inquiryId));
    if (!inq || inq.agentId !== me.id || !isOpen(inq.status)) return { ok: false, error: "That inquiry is closed or isn't yours." };
  }
  // The receipt must not be recorded already.
  const [usedPayment] = await db.select({ id: payments.id }).from(payments).where(eq(payments.receiptNo, d.receiptNo));
  const [usedReport] = await db
    .select({ id: reservationReports.id })
    .from(reservationReports)
    .where(and(eq(reservationReports.receiptNo, d.receiptNo), eq(reservationReports.status, "PENDING")));
  if (usedPayment || usedReport) return { ok: false, error: `Receipt ${d.receiptNo} is already recorded. Check the number.` };

  const countsOn = countsOnNow();
  const late = countsOn !== todayInManila();

  try {
    const id = await db.transaction(async (tx) => {
      // First report wins: only an available lot can be held.
      const held = await tx
        .update(lots)
        .set({ status: "RESERVED" })
        .where(and(eq(lots.id, lot.id), eq(lots.status, "AVAILABLE")))
        .returning({ id: lots.id });
      if (held.length === 0) return null;

      const [r] = await tx
        .insert(reservationReports)
        .values({
          agentId: me.id,
          lotId: lot.id,
          inquiryId: d.inquiryId || null,
          buyerName: d.buyerName,
          buyerPhone: d.buyerPhone,
          receiptNo: d.receiptNo,
          amount: pesoString(Number(amount)),
          method: d.method,
          referenceNo: d.referenceNo,
          notes: d.notes,
          reportedById: user.id,
          countsOn,
        })
        .returning({ id: reservationReports.id });
      const proof = await attachProof(tx, d.proofId, user.id, { reportId: r.id });
      await tx.insert(auditLogs).values([
        {
          actorId: user.id,
          action: "reservation.reported",
          entity: "reservation_report",
          entityId: r.id,
          after: {
            lot: lot.code,
            buyer: d.buyerName,
            receiptNo: d.receiptNo,
            amount: pesoString(Number(amount)),
            countsOn,
            ...(proof ? { proof: true } : {}),
          },
        },
        {
          actorId: user.id,
          action: "lot.held_for_report",
          entity: "lot",
          entityId: lot.id,
          before: { status: "AVAILABLE" },
          after: { status: "RESERVED", agent: me.fullName, buyer: d.buyerName },
        },
      ]);
      return r.id;
    });
    if (!id) return { ok: false, error: `Lot ${lot.code} was just reserved by someone else. Pick another lot.` };
    refresh();
    return {
      ok: true,
      id,
      message: late
        ? `Lot ${lot.code} is held for ${d.buyerName}. It's past ${CUTOFF_LABEL}, so this counts for ${formatDay(countsOn)}. The office will confirm it.`
        : `Lot ${lot.code} is held for ${d.buyerName}. The office will confirm it.`,
    };
  } catch (err) {
    if (brokeUniqueRule(err, "reservation_reports_one_pending_per_lot")) {
      return { ok: false, error: `Lot ${lot.code} was just reported by someone else. Pick another lot.` };
    }
    throw err;
  }
}

/** The office turns a report down. The lot goes back on sale. */
export async function rejectReport(raw: unknown): Promise<ReportResult> {
  const user = await requirePermission({ contract: ["create"] });
  const parsed = z
    .object({ id: z.string(), reason: z.string().trim().min(3, "Say why, so the agent knows.").max(300) })
    .safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Say why." };
  const { id, reason } = parsed.data;

  const [r] = await db.select().from(reservationReports).where(eq(reservationReports.id, id));
  if (!r) return { ok: false, error: "That report no longer exists." };
  if (r.status !== "PENDING") return { ok: false, error: "That report was already answered." };
  const [lot] = await db.select().from(lots).where(eq(lots.id, r.lotId));

  await db.transaction(async (tx) => {
    await tx
      .update(reservationReports)
      .set({ status: "REJECTED", rejectReason: reason, decidedById: user.id, decidedAt: new Date() })
      .where(eq(reservationReports.id, id));
    // Back on sale, unless something else has happened to the lot since.
    await tx.update(lots).set({ status: "AVAILABLE" }).where(and(eq(lots.id, r.lotId), eq(lots.status, "RESERVED")));
    await tx.insert(auditLogs).values([
      {
        actorId: user.id,
        action: "reservation.rejected",
        entity: "reservation_report",
        entityId: id,
        after: { lot: lot?.code ?? "", reason },
      },
      {
        actorId: user.id,
        action: "lot.released",
        entity: "lot",
        entityId: r.lotId,
        before: { status: "RESERVED" },
        after: { status: "AVAILABLE", reason: `Reported reservation rejected: ${reason}` },
      },
    ]);
  });
  refresh();
  // The agent hears by email, after the answer is saved.
  after(() => emailReportDecision(r.agentId, { lot: lot?.code ?? "", buyer: r.buyerName, confirmed: false, reason }));
  return { ok: true, id, message: `Rejected. Lot ${lot?.code ?? ""} is back on sale.` };
}
