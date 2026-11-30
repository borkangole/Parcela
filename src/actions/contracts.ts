"use server";

// Reserving a lot (making a contract), extending a reservation, cancelling, and the tax split.
// Admins only. Everything happens in one database transaction and is logged.
import { and, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { agents, auditLogs, buyers, contracts, inquiries, installments, lots, projects } from "@/db/schema";
import { planFor } from "@/data/projects";
import { TAX_PARTIES } from "@/lib/contracts";
import { dayToDate, todayInManila } from "@/lib/dates";
import { syncCommission } from "@/lib/commission-sync";
import { brokeUniqueRule } from "@/lib/db-errors";
import { isOpen } from "@/lib/inquiries";
import { toCentavos } from "@/lib/money";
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

const NewContract = z.object({
  lotId: z.string().min(1, "Pick a lot."),
  inquiryId: z.string().optional(),
  agentId: z.string().optional(),
  buyer: z.object({
    id: z.string().optional(),
    fullName: z.string().trim().max(120),
    phone: z.string().trim().max(40),
    email: z.string().trim().toLowerCase().max(200),
    address: z.string().trim().max(300),
  }),
  price: pesos("price"),
  reservationFee: pesos("reservation fee"),
  reservationInDownPayment: z.boolean(),
  downPayment: pesos("down payment"),
  downPaymentMonths: z.coerce.number().int(),
  termMonths: z.coerce.number().int(),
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
    termMonths: d.termMonths,
    interestRate: d.interestRate,
    reservedOn: d.reservedOn,
    downPaymentFirstDue: d.downPaymentFirstDue,
    balanceFirstDue: d.balanceFirstDue,
  };
  const problem = checkTerms(terms);
  if (problem) return { ok: false, error: problem };
  if (d.reservationExpiresOn < d.reservedOn) return { ok: false, error: "The reservation can't end before it starts." };
  if (!d.buyer.id && d.buyer.fullName.length < 2) return { ok: false, error: "Enter the buyer's full name." };
  if (d.buyer.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.buyer.email)) {
    return { ok: false, error: "The buyer's email address doesn't look right." };
  }
  const schedule = buildSchedule(terms);

  // Checks that need the database.
  const [lot] = await db.select().from(lots).where(eq(lots.id, d.lotId));
  if (!lot || lot.type !== "SALEABLE") return { ok: false, error: "That lot can't be sold." };
  if (lot.status !== "AVAILABLE") return { ok: false, error: `Lot ${lot.code} isn't available any more.` };
  if (d.agentId) {
    const [agent] = await db.select().from(agents).where(eq(agents.id, d.agentId));
    if (!agent || !agent.active) return { ok: false, error: "Pick an active agent, or no agent for a direct sale." };
  }
  if (d.buyer.id) {
    const [b] = await db.select({ id: buyers.id }).from(buyers).where(eq(buyers.id, d.buyer.id));
    if (!b) return { ok: false, error: "That buyer no longer exists. Pick again." };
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
        .where(and(eq(lots.id, lot.id), eq(lots.status, "AVAILABLE")))
        .returning({ id: lots.id });
      if (taken.length === 0) return null;

      const buyerId =
        d.buyer.id ??
        (
          await tx
            .insert(buyers)
            .values({
              fullName: d.buyer.fullName,
              phone: d.buyer.phone || null,
              email: d.buyer.email || null,
              address: d.buyer.address || null,
            })
            .returning({ id: buyers.id })
        )[0].id;

      // Next contract number in this project's series: CP-0001, CP-0002… (CN-0001 in
      // Consolacion). One at a time, so numbers never repeat.
      const [proj] = await tx.select({ slug: projects.slug }).from(projects).where(eq(projects.id, lot.projectId));
      const prefix = planFor(proj?.slug)?.contractPrefix ?? "C";
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('contract_no'))`);
      const [{ last }] = (
        await tx.execute<{ last: number | null }>(
          sql`select max(substring(contract_no from ${prefix.length + 2})::int) as last from contracts where contract_no ~ ${`^${prefix}-[0-9]+$`}`,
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
          reservationFee: pesoString(d.reservationFee),
          reservationInDownPayment: d.reservationInDownPayment,
          downPayment: pesoString(d.downPayment),
          downPaymentMonths: d.downPaymentMonths,
          termMonths: d.termMonths,
          interestRate: d.interestRate.toFixed(2),
          penaltyRate: d.penaltyRate.toFixed(2),
          monthlyAmortization: pesoString(schedule.monthly),
          reservedAt: dayToDate(d.reservedOn),
          reservationExpiresAt: dayToDate(d.reservationExpiresOn),
          startDate: dayToDate(d.balanceFirstDue),
          ...d.taxes,
        })
        .returning({ id: contracts.id });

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
          after: { contractNo, lot: lot.code, price: pesoString(d.price), total: pesoString(schedule.total) },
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
      await syncCommission(tx, contract.id, user.id);
      return { id: contract.id, contractNo };
    });

    if (!result) return { ok: false, error: `Lot ${lot.code} was just reserved by someone else.` };
    refresh(result.id);
    return { ok: true, id: result.id, message: `${result.contractNo} saved. Lot ${lot.code} is reserved.` };
  } catch (err) {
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

export async function cancelContract(raw: unknown): Promise<ContractResult> {
  const user = await requirePermission({ contract: ["cancel"] });
  const parsed = z
    .object({ id: z.string(), reason: z.string().trim().min(5, "Say why it's cancelled.").max(1000), refund: pesos("refund") })
    .safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const { id, reason, refund } = parsed.data;

  const [c] = await db.select().from(contracts).where(eq(contracts.id, id));
  if (!c) return { ok: false, error: "That contract no longer exists." };
  if (c.status === "CANCELLED") return { ok: false, error: "It's already cancelled." };
  if (c.status === "COMPLETED") return { ok: false, error: "A fully paid contract can't be cancelled here." };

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
        after: { status: "CANCELLED", reason, refund: refund > 0 ? pesoString(refund) : null },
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
