"use server";

// Reserving a lot (making a contract), extending a reservation, cancelling, and the tax split.
// Admins only. Everything happens in one database transaction and is logged.
import { and, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import {
  agents,
  auditLogs,
  buyers,
  commissions,
  contractBuyers,
  contracts,
  inquiries,
  installments,
  lots,
  paymentProofs,
  payments,
  projects,
  reservationReports,
} from "@/db/schema";
import { planFor } from "@/data/projects";
import { BALANCE_THROUGH, MAX_RESERVATION_DAYS } from "@/data/terms";
import { TAX_PARTIES } from "@/lib/contracts";
import { addDays, dateToDay, dayToDate, formatDay, todayInManila } from "@/lib/dates";
import { syncCommission } from "@/lib/commission-sync";
import { syncContract } from "@/lib/contract-status";
import { brokeUniqueRule } from "@/lib/db-errors";
import { isOpen } from "@/lib/inquiries";
import { getContract } from "@/lib/queries/contracts";
import { agentWorksIn } from "@/lib/queries/inquiries";
import { toCentavos } from "@/lib/money";
import { emailReportDecision } from "@/lib/notify";
import { buildSchedule, checkTerms } from "@/lib/schedule";
import { requirePermission } from "@/lib/session";

export type ContractResult = { ok: true; message: string; id: string } | { ok: false; error: string };

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.");
const pesos = (what: string) =>
  z.string().transform((s, ctx) => {
    const c = s.trim() === "" ? BigInt(0) : toCentavos(s);
    if (c === null) {
      ctx.addIssue({ code: "custom", message: `Enter the ${what} as a number, like 20000 or 20,000.50.` });
      return z.NEVER;
    }
    return Number(c);
  });
const rate = (what: string, max: number) =>
  z.string().transform((s, ctx) => {
    const n = s.trim() === "" ? 0 : Number(s.replace("%", ""));
    if (!Number.isFinite(n) || n < 0 || n > max) {
      ctx.addIssue({ code: "custom", message: `Enter the ${what} as a percent from 0 to ${max}.` });
      return z.NEVER;
    }
    return Math.round(n * 100) / 100;
  });
const party = z.enum(TAX_PARTIES);

// A buyer on the form: someone already in Parcela (id), or a new person's details.
const BuyerInput = z.object({
  id: z.string().optional(),
  fullName: z.string().trim().max(120),
  phone: z.string().trim().max(40),
  email: z.string().trim().toLowerCase().max(200),
  address: z.string().trim().max(300),
});
type BuyerInput = z.infer<typeof BuyerInput>;

/** Up to 4 buyers on one contract: the main one and 3 more. */
const MAX_CO_BUYERS = 3;

/** What's wrong with a buyer's details, or null. `who` names them in the message. */
function buyerProblem(b: BuyerInput, who: string): string | null {
  if (!b.id && b.fullName.length < 2) return `Enter ${who}'s full name.`;
  if (!b.id && b.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email)) return `${who}'s email address doesn't look right.`;
  return null;
}

const NewContract = z.object({
  lotId: z.string().min(1, "Pick a lot."),
  inquiryId: z.string().optional(),
  // Made from a reservation an agent reported: the lot is already held for it.
  reportId: z.string().optional(),
  agentId: z.string().optional(),
  buyer: BuyerInput,
  // The other buyers named on the contract, in order.
  coBuyers: z.array(BuyerInput).max(MAX_CO_BUYERS, `A contract can have up to ${MAX_CO_BUYERS + 1} buyers.`).default([]),
  price: pesos("price"),
  cashDiscount: pesos("cash discount").optional(),
  reservationFee: pesos("reservation fee"),
  reservationInDownPayment: z.boolean(),
  downPayment: pesos("down payment"),
  downPaymentMonths: z.coerce.number().int(),
  downPaymentInterestRate: rate("down payment interest", 5).default(0),
  termMonths: z.coerce.number().int(),
  // How the balance is paid after the down payment. None for a cash buyer.
  balanceThrough: z.enum(BALANCE_THROUGH).nullable().default(null),
  interestRate: rate("interest rate", 36),
  penaltyRate: rate("late penalty", 10),
  reservedOn: day,
  reservationExpiresOn: day,
  downPaymentFirstDue: day,
  balanceFirstDue: day,
  taxes: z.object({ cgtPaidBy: party, dstPaidBy: party, transferTaxPaidBy: party, registrationFeesPaidBy: party }),
});

function refresh(contractId?: string) {
  for (const p of ["/contracts", "/buyers", "/lots", "/inquiries", "/dashboard", "/agent", "/agent/lots", "/agents", "/commissions"]) {
    revalidatePath(p);
  }
  if (contractId) revalidatePath(`/contracts/${contractId}`);
}

const pesoString = (c: number) => (c / 100).toFixed(2);

export async function createContract(raw: unknown): Promise<ContractResult> {
  const user = await requirePermission({ contract: ["create"] });
  const parsed = NewContract.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form and try again." };
  const d = parsed.data;

  const terms = {
    price: d.price,
    reservationFee: d.reservationFee,
    reservationInDownPayment: d.reservationInDownPayment,
    downPayment: d.downPayment,
    downPaymentMonths: d.downPaymentMonths,
    downPaymentInterestRate: d.downPaymentInterestRate,
    termMonths: d.termMonths,
    interestRate: d.interestRate,
    reservedOn: d.reservedOn,
    downPaymentFirstDue: d.downPaymentFirstDue,
    balanceFirstDue: d.balanceFirstDue,
    balanceThrough: d.balanceThrough,
  };
  const problem = checkTerms(terms);
  if (problem) return { ok: false, error: problem };
  if (d.reservationExpiresOn < d.reservedOn) return { ok: false, error: "The reservation can't end before it starts." };
  if (d.reservationExpiresOn > addDays(d.reservedOn, MAX_RESERVATION_DAYS)) {
    return {
      ok: false,
      error: `A reservation holds a lot for ${MAX_RESERVATION_DAYS} days at most. Pick ${formatDay(addDays(d.reservedOn, MAX_RESERVATION_DAYS))} or earlier.`,
    };
  }
  const people = [d.buyer, ...d.coBuyers];
  for (const [i, b] of people.entries()) {
    const problem = buyerProblem(b, i === 0 ? "the buyer" : `buyer ${i + 1}`);
    if (problem) return { ok: false, error: problem.charAt(0).toUpperCase() + problem.slice(1) };
  }
  const picked = people.map((b) => b.id).filter((x): x is string => Boolean(x));
  if (new Set(picked).size !== picked.length) return { ok: false, error: "The same buyer is picked twice." };
  const schedule = buildSchedule(terms);

  // Checks that need the database.
  const [lot] = await db.select().from(lots).where(eq(lots.id, d.lotId));
  if (!lot || lot.type !== "SALEABLE") return { ok: false, error: "That lot can't be sold." };
  let report: typeof reservationReports.$inferSelect | null = null;
  if (d.reportId) {
    [report] = await db.select().from(reservationReports).where(eq(reservationReports.id, d.reportId));
    if (!report || report.status !== "PENDING") return { ok: false, error: "That reported reservation was already answered." };
    if (report.lotId !== lot.id) return { ok: false, error: `The agent reported a different lot. Keep the reported lot, or reject the report first.` };
  }
  // A lot held for a report is RESERVED already; any other lot must be available.
  if (lot.status !== (report ? "RESERVED" : "AVAILABLE")) return { ok: false, error: `Lot ${lot.code} isn't available any more.` };
  if (d.agentId) {
    const [agent] = await db.select().from(agents).where(eq(agents.id, d.agentId));
    if (!agent || !agent.active) return { ok: false, error: "Pick an active agent, or no agent for a direct sale." };
    if (!(await agentWorksIn(agent.id, lot.id))) {
      return { ok: false, error: `${agent.fullName} doesn't work in this subdivision. Pick another agent, or add it on the Agents page.` };
    }
  }
  if (picked.length) {
    const found = await db.select({ id: buyers.id }).from(buyers).where(inArray(buyers.id, picked));
    if (found.length !== picked.length) return { ok: false, error: "A buyer you picked no longer exists. Pick again." };
  }
  let inquiry: typeof inquiries.$inferSelect | null = null;
  if (d.inquiryId) {
    [inquiry] = await db.select().from(inquiries).where(eq(inquiries.id, d.inquiryId));
    if (!inquiry || !isOpen(inquiry.status)) return { ok: false, error: "That inquiry is already closed or reserved." };
  }

  try {
    const result = await db.transaction(async (tx) => {
      // The lot first: only one reservation can take it, even with two admins clicking at once.
      const taken = await tx
        .update(lots)
        .set({ status: "RESERVED" })
        .where(and(eq(lots.id, lot.id), eq(lots.status, report ? "RESERVED" : "AVAILABLE")))
        .returning({ id: lots.id });
      if (taken.length === 0) return null;

      // Each buyer: the one picked, or a new record from the details typed in.
      const buyerIdOf = async (b: BuyerInput) =>
        b.id ??
        (
          await tx
            .insert(buyers)
            .values({ fullName: b.fullName, phone: b.phone || null, email: b.email || null, address: b.address || null })
            .returning({ id: buyers.id })
        )[0].id;
      const buyerId = await buyerIdOf(d.buyer);
      const coBuyerIds: string[] = [];
      for (const b of d.coBuyers) coBuyerIds.push(await buyerIdOf(b));

      // Next contract number in this project's series: CP-0001, CP-0002… (CN-0001 in
      // Consolacion). One at a time, so numbers never repeat.
      const [proj] = await tx.select({ slug: projects.slug }).from(projects).where(eq(projects.id, lot.projectId));
      const prefix = planFor(proj?.slug)?.contractPrefix ?? "C";
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('contract_no'))`);
      const [{ last }] = (
        await tx.execute<{ last: number | null }>(
          // The number after the dash. (Not substring(… from $1): with a parameter, Postgres
          // reads it as a pattern to match, not a position, and the count goes wrong.)
          sql`select max(split_part(contract_no, '-', 2)::int) as last from contracts where contract_no ~ ${`^${prefix}-[0-9]+$`}`,
        )
      ).rows;
      const contractNo = `${prefix}-${String((last ?? 0) + 1).padStart(4, "0")}`;

      const [contract] = await tx
        .insert(contracts)
        .values({
          contractNo,
          lotId: lot.id,
          buyerId,
          agentId: d.agentId || inquiry?.agentId || null,
          inquiryId: inquiry?.id ?? null,
          status: "RESERVED",
          totalPrice: pesoString(d.price),
          cashDiscount: pesoString(d.cashDiscount ?? 0),
          reservationFee: pesoString(d.reservationFee),
          reservationInDownPayment: d.reservationInDownPayment,
          downPayment: pesoString(d.downPayment),
          downPaymentMonths: d.downPaymentMonths,
          downPaymentInterestRate: d.downPaymentInterestRate.toFixed(2),
          termMonths: d.termMonths,
          balanceThrough: d.balanceThrough,
          interestRate: d.interestRate.toFixed(2),
          penaltyRate: d.penaltyRate.toFixed(2),
          monthlyAmortization: pesoString(schedule.monthly),
          reservedAt: dayToDate(d.reservedOn),
          reservationExpiresAt: dayToDate(d.reservationExpiresOn),
          startDate: dayToDate(d.balanceFirstDue),
          ...d.taxes,
        })
        .returning({ id: contracts.id });

      if (coBuyerIds.length) {
        await tx
          .insert(contractBuyers)
          .values(coBuyerIds.map((buyerId, i) => ({ contractId: contract.id, buyerId, position: i + 2 })));
      }

      await tx.insert(installments).values(
        schedule.lines.map((l) => ({
          contractId: contract.id,
          number: l.number,
          kind: l.kind,
          dueDate: dayToDate(l.dueOn),
          amountDue: pesoString(l.amount),
        })),
      );

      if (inquiry) {
        await tx
          .update(inquiries)
          .set({ status: "RESERVED", lotId: lot.id, followUpOn: null })
          .where(eq(inquiries.id, inquiry.id));
        await tx.insert(auditLogs).values({
          actorId: user.id,
          action: "inquiry.updated",
          entity: "inquiry",
          entityId: inquiry.id,
          before: { status: inquiry.status },
          after: { status: "RESERVED", contract: contractNo },
        });
      }

      await tx.insert(auditLogs).values([
        {
          actorId: user.id,
          action: "contract.created",
          entity: "contract",
          entityId: contract.id,
          after: {
            contractNo,
            lot: lot.code,
            price: pesoString(d.price),
            ...(d.cashDiscount ? { cashDiscount: pesoString(d.cashDiscount) } : {}),
            total: pesoString(schedule.total),
            ...(coBuyerIds.length ? { buyers: coBuyerIds.length + 1 } : {}),
            ...(d.balanceThrough ? { balanceThrough: d.balanceThrough } : {}),
          },
        },
        {
          actorId: user.id,
          action: "lot.reserved",
          entity: "lot",
          entityId: lot.id,
          before: { status: "AVAILABLE" },
          after: { status: "RESERVED", contract: contractNo },
        },
      ]);
      // From an agent's report: it's confirmed, and the fee they collected is recorded with
      // their receipt, waiting to be verified like any payment.
      if (report) {
        await tx
          .update(reservationReports)
          .set({ status: "CONFIRMED", contractId: contract.id, decidedById: user.id, decidedAt: new Date() })
          .where(eq(reservationReports.id, report.id));
        const [p] = await tx
          .insert(payments)
          .values({
            contractId: contract.id,
            receiptNo: report.receiptNo,
            amount: report.amount,
            method: report.method,
            referenceNo: report.referenceNo,
            paidAt: report.createdAt,
            notes: report.notes ? `Collected by the agent. ${report.notes}` : "Collected by the agent.",
            recordedById: report.reportedById,
          })
          .returning({ id: payments.id });
        // The agent's proof of payment now proves the reservation fee payment too.
        await tx.update(paymentProofs).set({ paymentId: p.id }).where(eq(paymentProofs.reportId, report.id));
        await tx.insert(auditLogs).values([
          {
            actorId: user.id,
            action: "reservation.confirmed",
            entity: "reservation_report",
            entityId: report.id,
            after: { lot: lot.code, contract: contractNo },
          },
          {
            actorId: report.reportedById,
            action: "payment.recorded",
            entity: "contract",
            entityId: contract.id,
            after: { paymentId: p.id, receiptNo: report.receiptNo, amount: report.amount, method: report.method },
          },
        ]);
      }
      await syncCommission(tx, contract.id, user.id);
      return { id: contract.id, contractNo };
    });

    if (!result) return { ok: false, error: `Lot ${lot.code} was just reserved by someone else.` };
    refresh(result.id);
    revalidatePath("/payments");
    if (report) {
      const { agentId, buyerName } = report;
      after(() => emailReportDecision(agentId, { lot: lot.code, buyer: buyerName, confirmed: true, contractNo: result.contractNo }));
    }
    return {
      ok: true,
      id: result.id,
      message: report
        ? `${result.contractNo} saved. Lot ${lot.code} is reserved. The agent's receipt ${report.receiptNo} is waiting to be verified.`
        : `${result.contractNo} saved. Lot ${lot.code} is reserved.`,
    };
  } catch (err) {
    if (brokeUniqueRule(err, "payments_receipt_no_unique")) {
      return { ok: false, error: `The agent's receipt ${report?.receiptNo ?? ""} is already recorded on another payment. Check it with the agent.` };
    }
    // The database's own guard: one open contract per lot.
    if (brokeUniqueRule(err, "contracts_one_open_per_lot")) {
      return { ok: false, error: `Lot ${lot.code} already has an open contract.` };
    }
    throw err;
  }
}

// ─────────────────────────── Extend a reservation ───────────────────────────

export async function extendReservation(raw: unknown): Promise<ContractResult> {
  const user = await requirePermission({ contract: ["create"] });
  const parsed = z.object({ id: z.string(), until: day }).safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Pick the new end date." };
  const { id, until } = parsed.data;
  if (until < todayInManila()) return { ok: false, error: "Pick a date from today on." };

  const [c] = await db.select().from(contracts).where(eq(contracts.id, id));
  if (!c) return { ok: false, error: "That contract no longer exists." };
  if (c.status !== "RESERVED") return { ok: false, error: "Only a reservation can be extended." };
  const latest = addDays(dateToDay(c.reservedAt), MAX_RESERVATION_DAYS);
  if (until > latest) {
    return {
      ok: false,
      error: `A reservation holds a lot for ${MAX_RESERVATION_DAYS} days at most, so ${formatDay(latest)} is the latest date.`,
    };
  }

  await db.transaction(async (tx) => {
    await tx.update(contracts).set({ reservationExpiresAt: dayToDate(until) }).where(eq(contracts.id, id));
    await tx.insert(auditLogs).values({
      actorId: user.id,
      action: "contract.extended",
      entity: "contract",
      entityId: id,
      before: { reservationExpiresAt: c.reservationExpiresAt?.toISOString() ?? null },
      after: { until },
    });
  });
  refresh(id);
  return { ok: true, id, message: "Reservation extended." };
}

// ─────────────────────────── Cancel ───────────────────────────
// For a buyer who backs out. Taking a lot back from a buyer who stopped paying is a forfeiture,
// with 3 notices first (actions/forfeiture.ts), so this can't be used to skip them.

export async function cancelContract(raw: unknown): Promise<ContractResult> {
  const user = await requirePermission({ contract: ["cancel"] });
  const parsed = z
    .object({
      id: z.string(),
      reason: z.string().trim().min(5, "Say why it's cancelled.").max(1000),
      refund: pesos("refund"),
      buyerAsked: z.boolean().default(false),
    })
    .safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const { id, reason, refund, buyerAsked } = parsed.data;

  const [c] = await db.select().from(contracts).where(eq(contracts.id, id));
  if (!c) return { ok: false, error: "That contract no longer exists." };
  if (c.status === "CANCELLED") return { ok: false, error: "It's already cancelled." };
  if (c.status === "COMPLETED") return { ok: false, error: "A fully paid contract can't be cancelled here." };
  // Lapsed or in default: only if the buyer asked, or once all 3 notices have run out.
  const f = (await getContract(id))?.forfeiture;
  if (f && !buyerAsked && !(f.next === "FORFEIT" && f.ready)) {
    return { ok: false, error: "The buyer must get 3 notices first. Cancel now only if the buyer asked for it, and tick the box to say so." };
  }

  await db.transaction(async (tx) => {
    await tx
      .update(contracts)
      .set({
        status: "CANCELLED",
        cancelledAt: new Date(),
        cancelledById: user.id,
        cancelReason: reason,
        refundAmount: refund > 0 ? pesoString(refund) : null,
      })
      .where(eq(contracts.id, id));
    // The lot goes back on sale.
    await tx
      .update(lots)
      .set({ status: "AVAILABLE" })
      .where(and(eq(lots.id, c.lotId), inArray(lots.status, ["RESERVED", "SOLD"])));
    if (c.inquiryId) {
      await tx
        .update(inquiries)
        .set({ status: "LOST", followUpOn: null, notes: `Contract ${c.contractNo} cancelled: ${reason}` })
        .where(and(eq(inquiries.id, c.inquiryId), eq(inquiries.status, "RESERVED")));
    }
    await tx.insert(auditLogs).values([
      {
        actorId: user.id,
        action: "contract.cancelled",
        entity: "contract",
        entityId: id,
        before: { status: c.status },
        after: { status: "CANCELLED", reason, refund: refund > 0 ? pesoString(refund) : null, ...(f && buyerAsked ? { buyerAsked } : {}) },
      },
      {
        actorId: user.id,
        action: "lot.contract_cancelled",
        entity: "lot",
        entityId: c.lotId,
        after: { status: "AVAILABLE", contract: c.contractNo },
      },
    ]);
    await syncCommission(tx, id, user.id);
  });
  refresh(id);
  return { ok: true, id, message: `${c.contractNo} is cancelled and the lot is available again.` };
}

// ─────────────────────────── Who pays the taxes ───────────────────────────

export async function updateTaxes(raw: unknown): Promise<ContractResult> {
  const user = await requirePermission({ contract: ["create"] });
  const parsed = z
    .object({
      id: z.string(),
      taxes: z.object({ cgtPaidBy: party, dstPaidBy: party, transferTaxPaidBy: party, registrationFeesPaidBy: party }),
    })
    .safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Pick who pays each one." };
  const { id, taxes } = parsed.data;
  const [c] = await db.select().from(contracts).where(eq(contracts.id, id));
  if (!c) return { ok: false, error: "That contract no longer exists." };
  if (c.status === "CANCELLED") return { ok: false, error: "This contract is cancelled." };

  await db.transaction(async (tx) => {
    await tx.update(contracts).set(taxes).where(eq(contracts.id, id));
    await tx.insert(auditLogs).values({
      actorId: user.id,
      action: "contract.taxes_changed",
      entity: "contract",
      entityId: id,
      before: {
        cgtPaidBy: c.cgtPaidBy,
        dstPaidBy: c.dstPaidBy,
        transferTaxPaidBy: c.transferTaxPaidBy,
        registrationFeesPaidBy: c.registrationFeesPaidBy,
      },
      after: taxes,
    });
  });
  refresh(id);
  return { ok: true, id, message: "Saved." };
}

// ─────────────────────────── More than one buyer ───────────────────────────

/** Name another buyer on a contract: someone already in Parcela, or a new person. */
export async function addContractBuyer(raw: unknown): Promise<ContractResult> {
  const user = await requirePermission({ contract: ["create"] });
  const parsed = z.object({ id: z.string(), buyer: BuyerInput }).safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Check the buyer's details." };
  const { id, buyer } = parsed.data;
  const problem = buyerProblem(buyer, "the buyer");
  if (problem) return { ok: false, error: problem.charAt(0).toUpperCase() + problem.slice(1) };

  const [c] = await db.select().from(contracts).where(eq(contracts.id, id));
  if (!c) return { ok: false, error: "That contract no longer exists." };
  if (c.status === "CANCELLED") return { ok: false, error: "This contract is cancelled." };
  const others = await db.select().from(contractBuyers).where(eq(contractBuyers.contractId, id));
  if (others.length >= MAX_CO_BUYERS) return { ok: false, error: `A contract can have up to ${MAX_CO_BUYERS + 1} buyers.` };
  if (buyer.id && (buyer.id === c.buyerId || others.some((o) => o.buyerId === buyer.id))) {
    return { ok: false, error: "That buyer is already on this contract." };
  }

  const name = await db.transaction(async (tx) => {
    let buyerId = buyer.id;
    let fullName = buyer.fullName;
    if (buyerId) {
      const [b] = await tx.select({ fullName: buyers.fullName }).from(buyers).where(eq(buyers.id, buyerId));
      if (!b) return null;
      fullName = b.fullName;
    } else {
      [{ id: buyerId }] = await tx
        .insert(buyers)
        .values({ fullName, phone: buyer.phone || null, email: buyer.email || null, address: buyer.address || null })
        .returning({ id: buyers.id });
    }
    const position = Math.max(1, ...others.map((o) => o.position)) + 1;
    await tx.insert(contractBuyers).values({ contractId: id, buyerId: buyerId!, position });
    await tx.insert(auditLogs).values({
      actorId: user.id,
      action: "contract.buyer_added",
      entity: "contract",
      entityId: id,
      after: { name: fullName },
    });
    return fullName;
  });
  if (!name) return { ok: false, error: "That buyer no longer exists. Pick again." };
  refresh(id);
  return { ok: true, id, message: `${name} is on the contract now.` };
}

/** Take a buyer off a contract. The main buyer stays: a contract always has one. */
export async function removeContractBuyer(raw: unknown): Promise<ContractResult> {
  const user = await requirePermission({ contract: ["create"] });
  const parsed = z.object({ id: z.string(), buyerId: z.string() }).safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Pick a buyer." };
  const { id, buyerId } = parsed.data;
  const [c] = await db.select().from(contracts).where(eq(contracts.id, id));
  if (!c) return { ok: false, error: "That contract no longer exists." };
  if (c.status === "CANCELLED") return { ok: false, error: "This contract is cancelled." };

  const [b] = await db.select({ fullName: buyers.fullName }).from(buyers).where(eq(buyers.id, buyerId));
  const removed = await db.transaction(async (tx) => {
    const gone = await tx
      .delete(contractBuyers)
      .where(and(eq(contractBuyers.contractId, id), eq(contractBuyers.buyerId, buyerId)))
      .returning({ buyerId: contractBuyers.buyerId });
    if (gone.length === 0) return false;
    await tx.insert(auditLogs).values({
      actorId: user.id,
      action: "contract.buyer_removed",
      entity: "contract",
      entityId: id,
      before: { name: b?.fullName ?? "A buyer" },
    });
    return true;
  });
  if (!removed) return { ok: false, error: "That buyer isn't on this contract." };
  refresh(id);
  return { ok: true, id, message: `${b?.fullName ?? "The buyer"} is off the contract.` };
}

// ─────────────────────────── Edit ───────────────────────────
// The agent and the reservation's end date can change anytime. The price and payment terms can
// change until the buyer has paid more than the reservation fee: then the schedule is made again
// from the new terms. After that the terms are what the buyer is paying on, and a real change is
// a new contract (cancel this one).

const EditContract = z.object({
  id: z.string().min(1),
  agentId: z.string().default(""),
  reservationExpiresOn: day.optional(),
  terms: z
    .object({
      price: pesos("price"),
      reservationFee: pesos("reservation fee"),
      reservationInDownPayment: z.boolean(),
      downPayment: pesos("down payment"),
      downPaymentMonths: z.coerce.number().int(),
      downPaymentInterestRate: rate("down payment interest", 5),
      termMonths: z.coerce.number().int(),
      balanceThrough: z.enum(BALANCE_THROUGH).nullable(),
      interestRate: rate("interest rate", 36),
      penaltyRate: rate("late penalty", 10),
      reservedOn: day,
      downPaymentFirstDue: day,
      balanceFirstDue: day,
    })
    .optional(),
});

/** What the buyer has paid that counts (verified, not voided), in centavos. */
async function countedPaid(contractId: string) {
  const [row] = await db
    .select({ paid: sql<string>`coalesce(sum(${payments.amount}), 0)` })
    .from(payments)
    .where(and(eq(payments.contractId, contractId), sql`${payments.verifiedAt} is not null`, sql`${payments.voidedAt} is null`));
  return Math.round(Number(row?.paid ?? 0) * 100);
}

/** Why the terms can't be changed any more, or null. Shown on the contract page too. */
export async function contractTermsLock(id: string): Promise<string | null> {
  await requirePermission({ contract: ["view"] });
  const [c] = await db.select().from(contracts).where(eq(contracts.id, id));
  if (!c) return "That contract no longer exists.";
  if (c.status === "CANCELLED") return "It's cancelled.";
  if (c.status === "COMPLETED") return "It's fully paid.";
  const paid = await countedPaid(id);
  const fee = Math.round(Number(c.reservationFee) * 100);
  if (paid > fee) {
    return "The buyer has paid more than the reservation fee, so the terms are set. To change them, cancel and make a new contract.";
  }
  return null;
}

export async function updateContract(raw: unknown): Promise<ContractResult> {
  const user = await requirePermission({ contract: ["create"] });
  const parsed = EditContract.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form and try again." };
  const d = parsed.data;

  const [c] = await db.select().from(contracts).where(eq(contracts.id, d.id));
  if (!c) return { ok: false, error: "That contract no longer exists." };
  if (c.status === "CANCELLED") return { ok: false, error: "This contract is cancelled, so it can't be changed." };

  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  const set: Partial<typeof contracts.$inferInsert> = {};

  // The agent. Not once a commission on this sale has been paid: that money went to someone.
  const agentId = d.agentId || null;
  if (agentId !== c.agentId) {
    const [paidOut] = await db
      .select({ id: commissions.id })
      .from(commissions)
      .where(and(eq(commissions.contractId, c.id), eq(commissions.status, "PAID")))
      .limit(1);
    if (paidOut) return { ok: false, error: "A commission on this sale was already paid, so the agent can't change." };
    if (agentId) {
      const [agent] = await db.select().from(agents).where(eq(agents.id, agentId));
      if (!agent || !agent.active) return { ok: false, error: "Pick an active agent, or no agent for a direct sale." };
      if (!(await agentWorksIn(agent.id, c.lotId))) {
        return { ok: false, error: `${agent.fullName} doesn't work in this subdivision. Add it on the Agents page first.` };
      }
    }
    const names = await db
      .select({ id: agents.id, name: agents.fullName })
      .from(agents)
      .where(inArray(agents.id, [c.agentId ?? "", agentId ?? ""]));
    const nameOf = (x: string | null) => names.find((n) => n.id === x)?.name ?? "No agent";
    set.agentId = agentId;
    before.agent = nameOf(c.agentId);
    after.agent = nameOf(agentId);
  }

  // The terms, while they can still change.
  let schedule: ReturnType<typeof buildSchedule> | null = null;
  const t = d.terms;
  const reservedOn = t?.reservedOn ?? dateToDay(c.reservedAt);
  if (t) {
    const lock = await contractTermsLock(c.id);
    if (lock) return { ok: false, error: lock };
    const paid = await countedPaid(c.id);
    const oldFee = Math.round(Number(c.reservationFee) * 100);
    if (paid > 0 && t.reservationFee !== oldFee) {
      return { ok: false, error: "The reservation fee is already paid, so it stays the same. The rest of the terms can change." };
    }
    const terms = {
      price: t.price,
      reservationFee: t.reservationFee,
      reservationInDownPayment: t.reservationInDownPayment,
      downPayment: t.downPayment,
      downPaymentMonths: t.downPaymentMonths,
      downPaymentInterestRate: t.downPaymentInterestRate,
      termMonths: t.termMonths,
      interestRate: t.interestRate,
      reservedOn: t.reservedOn,
      downPaymentFirstDue: t.downPaymentFirstDue,
      balanceFirstDue: t.balanceFirstDue,
      balanceThrough: t.balanceThrough,
    };
    const problem = checkTerms(terms);
    if (problem) return { ok: false, error: problem };
    schedule = buildSchedule(terms);
    const next = {
      totalPrice: pesoString(t.price),
      reservationFee: pesoString(t.reservationFee),
      reservationInDownPayment: t.reservationInDownPayment,
      downPayment: pesoString(t.downPayment),
      downPaymentMonths: t.downPaymentMonths,
      downPaymentInterestRate: t.downPaymentInterestRate.toFixed(2),
      termMonths: t.termMonths,
      balanceThrough: t.balanceThrough,
      interestRate: t.interestRate.toFixed(2),
      penaltyRate: t.penaltyRate.toFixed(2),
      monthlyAmortization: pesoString(schedule.monthly),
      reservedAt: dayToDate(t.reservedOn),
      startDate: dayToDate(t.balanceFirstDue),
    };
    // Log only what really changed, in words and numbers people read.
    const was: Record<keyof typeof next, unknown> = {
      totalPrice: c.totalPrice,
      reservationFee: c.reservationFee,
      reservationInDownPayment: c.reservationInDownPayment,
      downPayment: c.downPayment,
      downPaymentMonths: c.downPaymentMonths,
      downPaymentInterestRate: c.downPaymentInterestRate,
      termMonths: c.termMonths,
      balanceThrough: c.balanceThrough,
      interestRate: c.interestRate,
      penaltyRate: c.penaltyRate,
      monthlyAmortization: c.monthlyAmortization,
      reservedAt: c.reservedAt,
      startDate: c.startDate,
    };
    const same = (a: unknown, b: unknown) =>
      a instanceof Date || b instanceof Date
        ? (a instanceof Date ? dateToDay(a) : a) === (b instanceof Date ? dateToDay(b) : b)
        : typeof a === "string" && typeof b === "string" && !Number.isNaN(Number(a)) && !Number.isNaN(Number(b))
          ? Number(a) === Number(b)
          : a === b;
    for (const k of Object.keys(next) as (keyof typeof next)[]) {
      if (!same(was[k], next[k])) {
        before[k] = was[k] instanceof Date ? dateToDay(was[k] as Date) : was[k];
        after[k] = next[k] instanceof Date ? dateToDay(next[k] as Date) : next[k];
      }
    }
    Object.assign(set, next);
  }

  // The reservation's end date: only on a reservation, and within 30 days of it.
  if (d.reservationExpiresOn) {
    const current = c.reservationExpiresAt ? dateToDay(c.reservationExpiresAt) : null;
    if (d.reservationExpiresOn !== current) {
      if (c.status !== "RESERVED") {
        return { ok: false, error: "The buyer has started paying, so the reservation has no end date any more." };
      }
      if (d.reservationExpiresOn < reservedOn) return { ok: false, error: "The reservation can't end before it starts." };
      const latest = addDays(reservedOn, MAX_RESERVATION_DAYS);
      if (d.reservationExpiresOn > latest) {
        const last = formatDay(latest);
        return { ok: false, error: `A reservation holds a lot for ${MAX_RESERVATION_DAYS} days at most. Pick ${last} or earlier.` };
      }
      set.reservationExpiresAt = dayToDate(d.reservationExpiresOn);
      before.reservationExpiresAt = current;
      after.reservationExpiresAt = d.reservationExpiresOn;
    }
  }

  if (Object.keys(after).length === 0) return { ok: true, id: c.id, message: "Nothing changed." };

  await db.transaction(async (tx) => {
    await tx.update(contracts).set(set).where(eq(contracts.id, c.id));
    if (schedule) {
      // Payments aren't tied to lines (they're applied in date order), so the lines can be made again.
      await tx.delete(installments).where(eq(installments.contractId, c.id));
      await tx.insert(installments).values(
        schedule.lines.map((l) => ({
          contractId: c.id,
          number: l.number,
          kind: l.kind,
          dueDate: dayToDate(l.dueOn),
          amountDue: pesoString(l.amount),
        })),
      );
    }
    await tx.insert(auditLogs).values({ actorId: user.id, action: "contract.edited", entity: "contract", entityId: c.id, before, after });
    if (schedule) await syncContract(tx, c.id, user.id);
    await syncCommission(tx, c.id, user.id);
  });
  refresh(c.id);
  revalidatePath("/payments");
  const remade = schedule && Object.keys(after).some((k) => k !== "agent" && k !== "reservationExpiresAt");
  return { ok: true, id: c.id, message: remade ? "Saved. The payment schedule is made again from the new terms." : "Saved." };
}
