// Data for the Contracts and Buyers pages.
import "server-only";
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { agents, blocks, buyers, contracts, installments, lots, payments } from "@/db/schema";
import { type AllocatedLine, allocate, type ContractStatus, labelLines, type TaxParty } from "@/lib/contracts";
import { dateToDay, todayInManila } from "@/lib/dates";
import type { ScheduleKind } from "@/lib/schedule";

const cents = (s: string | number | null) => Math.round(Number(s ?? 0) * 100);

/** Verified, non-voided payments per contract, in centavos. */
async function paidByContract(ids: string[]) {
  if (ids.length === 0) return new Map<string, number>();
  const rows = await db
    .select({ contractId: payments.contractId, total: sql<string>`sum(${payments.amount})` })
    .from(payments)
    .where(and(inArray(payments.contractId, ids), isNotNull(payments.verifiedAt), isNull(payments.voidedAt)))
    .groupBy(payments.contractId);
  return new Map(rows.map((r) => [r.contractId, cents(r.total)]));
}

async function linesByContract(ids: string[]) {
  const map = new Map<string, { number: number; kind: ScheduleKind; dueOn: string; amount: number }[]>();
  if (ids.length === 0) return map;
  const rows = await db
    .select()
    .from(installments)
    .where(inArray(installments.contractId, ids))
    .orderBy(asc(installments.contractId), asc(installments.number));
  for (const r of rows) {
    const list = map.get(r.contractId) ?? [];
    list.push({ number: r.number, kind: r.kind, dueOn: dateToDay(r.dueDate), amount: cents(r.amountDue) });
    map.set(r.contractId, list);
  }
  return map;
}

export type ContractRow = {
  id: string;
  contractNo: string;
  status: ContractStatus;
  buyerId: string;
  buyerName: string;
  buyerPhone: string | null;
  lotCode: string;
  agentName: string | null;
  price: number; // centavos
  total: number; // everything scheduled, centavos
  paid: number;
  late: number; // overdue and unpaid
  next: { label: string; dueOn: string; amount: number } | null;
  reservedOn: string;
  reservationExpiresOn: string | null;
};

export async function getContracts(): Promise<ContractRow[]> {
  const rows = await db
    .select({
      id: contracts.id,
      contractNo: contracts.contractNo,
      status: contracts.status,
      buyerId: buyers.id,
      buyerName: buyers.fullName,
      buyerPhone: buyers.phone,
      lotCode: lots.code,
      agentName: agents.fullName,
      price: contracts.totalPrice,
      reservedAt: contracts.reservedAt,
      reservationExpiresAt: contracts.reservationExpiresAt,
    })
    .from(contracts)
    .innerJoin(buyers, eq(buyers.id, contracts.buyerId))
    .innerJoin(lots, eq(lots.id, contracts.lotId))
    .leftJoin(agents, eq(agents.id, contracts.agentId))
    .orderBy(desc(contracts.reservedAt));

  const ids = rows.map((r) => r.id);
  const [paid, lines] = await Promise.all([paidByContract(ids), linesByContract(ids)]);
  const today = todayInManila();

  return rows.map((r) => {
    const sched = labelLines(lines.get(r.id) ?? []);
    const alloc = allocate(sched, paid.get(r.id) ?? 0, today);
    const open = r.status !== "CANCELLED";
    const next = open ? alloc.find((l) => l.state !== "PAID") : undefined;
    return {
      id: r.id,
      contractNo: r.contractNo,
      status: r.status,
      buyerId: r.buyerId,
      buyerName: r.buyerName,
      buyerPhone: r.buyerPhone,
      lotCode: r.lotCode,
      agentName: r.agentName,
      price: cents(r.price),
      total: alloc.reduce((s, l) => s + l.amount, 0),
      paid: paid.get(r.id) ?? 0,
      late: open ? alloc.filter((l) => l.state === "LATE").reduce((s, l) => s + l.amount - l.paid, 0) : 0,
      next: next ? { label: next.label, dueOn: next.dueOn, amount: next.amount - next.paid } : null,
      reservedOn: dateToDay(r.reservedAt),
      reservationExpiresOn: r.reservationExpiresAt ? dateToDay(r.reservationExpiresAt) : null,
    };
  });
}

export type ContractDetail = Awaited<ReturnType<typeof getContract>>;

export async function getContract(id: string) {
  const [row] = await db
    .select({ contract: contracts, buyer: buyers, lot: lots, block: blocks.name, agent: agents })
    .from(contracts)
    .innerJoin(buyers, eq(buyers.id, contracts.buyerId))
    .innerJoin(lots, eq(lots.id, contracts.lotId))
    .leftJoin(blocks, eq(blocks.id, lots.blockId))
    .leftJoin(agents, eq(agents.id, contracts.agentId))
    .where(eq(contracts.id, id));
  if (!row) return null;

  const [paid, lines] = await Promise.all([paidByContract([id]), linesByContract([id])]);
  const today = todayInManila();
  const schedule: AllocatedLine[] = allocate(labelLines(lines.get(id) ?? []), paid.get(id) ?? 0, today);
  const c = row.contract;

  return {
    id: c.id,
    contractNo: c.contractNo,
    status: c.status,
    inquiryId: c.inquiryId,
    price: cents(c.totalPrice),
    reservationFee: cents(c.reservationFee),
    downPayment: cents(c.downPayment),
    reservationInDownPayment: c.reservationInDownPayment,
    downPaymentMonths: c.downPaymentMonths,
    termMonths: c.termMonths,
    interestRate: Number(c.interestRate),
    penaltyRate: Number(c.penaltyRate),
    monthly: cents(c.monthlyAmortization),
    reservedOn: dateToDay(c.reservedAt),
    reservationExpiresOn: c.reservationExpiresAt ? dateToDay(c.reservationExpiresAt) : null,
    taxes: {
      cgtPaidBy: c.cgtPaidBy as TaxParty | null,
      dstPaidBy: c.dstPaidBy as TaxParty | null,
      transferTaxPaidBy: c.transferTaxPaidBy as TaxParty | null,
      registrationFeesPaidBy: c.registrationFeesPaidBy as TaxParty | null,
    },
    cancelledAt: c.cancelledAt?.toISOString() ?? null,
    cancelReason: c.cancelReason,
    refund: c.refundAmount !== null ? cents(c.refundAmount) : null,
    buyer: {
      id: row.buyer.id,
      fullName: row.buyer.fullName,
      phone: row.buyer.phone,
      email: row.buyer.email,
      address: row.buyer.address,
    },
    lot: { id: row.lot.id, code: row.lot.code, block: row.block, area: Number(row.lot.area) },
    agent: row.agent ? { id: row.agent.id, fullName: row.agent.fullName } : null,
    schedule,
    paid: paid.get(id) ?? 0,
    today,
  };
}

export type BuyerRow = {
  id: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  contracts: { id: string; contractNo: string; lotCode: string; status: ContractStatus }[];
  createdAt: string;
};

export async function getBuyers(): Promise<BuyerRow[]> {
  const rows = await db.select().from(buyers).orderBy(asc(buyers.fullName));
  const deals = await db
    .select({
      buyerId: contracts.buyerId,
      id: contracts.id,
      contractNo: contracts.contractNo,
      status: contracts.status,
      lotCode: lots.code,
    })
    .from(contracts)
    .innerJoin(lots, eq(lots.id, contracts.lotId))
    .orderBy(desc(contracts.reservedAt));
  return rows.map((b) => ({
    id: b.id,
    fullName: b.fullName,
    phone: b.phone,
    email: b.email,
    address: b.address,
    notes: b.notes,
    contracts: deals
      .filter((d) => d.buyerId === b.id)
      .map((d) => ({ id: d.id, contractNo: d.contractNo, lotCode: d.lotCode, status: d.status })),
    createdAt: b.createdAt.toISOString(),
  }));
}
