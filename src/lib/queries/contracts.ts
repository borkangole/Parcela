// Data for the Contracts and Buyers pages.
import "server-only";
import { and, asc, desc, eq, inArray, isNotNull, isNull, like, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  agents,
  blocks,
  buyers,
  contractBuyers,
  contracts,
  forfeitureNotices,
  installments,
  lots,
  payments,
  projects,
  user,
} from "@/db/schema";
import {
  type AllocatedLine,
  allocate,
  type ContractStatus,
  labelLines,
  type Possession,
  possession,
  type Standing,
  standing,
  type TaxParty,
} from "@/lib/contracts";
import { addDays, dateToDay, todayInManila } from "@/lib/dates";
import { type Forfeiture, forfeitureCase, forfeitureOf, type Notice, type NoticeNumber } from "@/lib/notices";
import { proofsFor } from "@/lib/proofs";
import type { ScheduleKind } from "@/lib/schedule";

const cents = (s: string | number | null) => Math.round(Number(s ?? 0) * 100);

export type CoBuyer = { id: string; fullName: string; phone: string | null; email: string | null; address: string | null };

/** The other buyers on each contract, in the order they're named. The main buyer isn't here. */
async function coBuyersByContract(ids: string[]) {
  const out = new Map<string, CoBuyer[]>();
  if (ids.length === 0) return out;
  const rows = await db
    .select({
      contractId: contractBuyers.contractId,
      id: buyers.id,
      fullName: buyers.fullName,
      phone: buyers.phone,
      email: buyers.email,
      address: buyers.address,
    })
    .from(contractBuyers)
    .innerJoin(buyers, eq(buyers.id, contractBuyers.buyerId))
    .where(inArray(contractBuyers.contractId, ids))
    .orderBy(asc(contractBuyers.position));
  for (const { contractId, ...b } of rows) out.set(contractId, [...(out.get(contractId) ?? []), b]);
  return out;
}

/** Everyone on a contract, for headings and receipts: "Maria Cuenca and Angelo Cuenca". */
export function buyerNames(main: string, others: { fullName: string }[]): string {
  const all = [main, ...others.map((o) => o.fullName)];
  return all.length <= 2 ? all.join(" and ") : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`;
}

/** Verified, non-voided payments per contract, in centavos. Only these count. */
async function paidByContract(ids: string[]) {
  if (ids.length === 0) return new Map<string, number>();
  const rows = await db
    .select({ contractId: payments.contractId, total: sql<string>`sum(${payments.amount})` })
    .from(payments)
    .where(and(inArray(payments.contractId, ids), isNotNull(payments.verifiedAt), isNull(payments.voidedAt)))
    .groupBy(payments.contractId);
  return new Map(rows.map((r) => [r.contractId, cents(r.total)]));
}

/** Recorded but not yet verified (and not voided), per contract, in centavos. */
async function pendingByContract(ids: string[]) {
  if (ids.length === 0) return new Map<string, number>();
  const rows = await db
    .select({ contractId: payments.contractId, total: sql<string>`sum(${payments.amount})` })
    .from(payments)
    .where(and(inArray(payments.contractId, ids), isNull(payments.verifiedAt), isNull(payments.voidedAt)))
    .groupBy(payments.contractId);
  return new Map(rows.map((r) => [r.contractId, cents(r.total)]));
}

/** Forfeiture notices sent on each contract, oldest first, leaving out the withdrawn ones. */
async function noticesByContract(ids: string[]) {
  const out = new Map<string, Notice[]>();
  if (ids.length === 0) return out;
  const rows = await db
    .select({ n: forfeitureNotices, issuedBy: user.name })
    .from(forfeitureNotices)
    .leftJoin(user, eq(user.id, forfeitureNotices.issuedById))
    .where(and(inArray(forfeitureNotices.contractId, ids), isNull(forfeitureNotices.withdrawnAt)))
    .orderBy(asc(forfeitureNotices.createdAt), asc(forfeitureNotices.number));
  for (const { n, issuedBy } of rows) {
    const list = out.get(n.contractId) ?? [];
    list.push({
      id: n.id,
      number: n.number as NoticeNumber,
      reason: n.reason,
      since: n.since,
      amountDue: cents(n.amountDue),
      missedPayments: n.missedPayments,
      issuedOn: n.issuedOn,
      nextOn: n.nextOn,
      delivery: n.delivery,
      issuedBy,
    });
    out.set(n.contractId, list);
  }
  return out;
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
  buyerName: string; // the main buyer
  coBuyerNames: string[]; // anyone else named on the contract
  buyerPhone: string | null;
  lotCode: string;
  agentId: string | null;
  agentName: string | null;
  price: number; // centavos
  total: number; // everything scheduled, centavos
  paid: number;
  pending: number; // recorded, waiting to be verified
  late: number; // overdue and unpaid
  lateSince: string | null; // due day of the oldest late amount
  standing: Standing; // payments missed in a row, and whether that's a default
  possession: Possession | null; // the contract's possession point (e.g. 60% paid), if it has one
  penaltyRate: number; // % a month
  next: { label: string; dueOn: string; amount: number } | null;
  /** Every scheduled amount, with what's covered. */
  lines: AllocatedLine[];
  reservedOn: string;
  reservationExpiresOn: string | null;
  /** Lapsed or in default: which of the 3 notices were sent, and what comes next. */
  forfeiture: Forfeiture | null;
  forfeited: boolean; // cancelled by AAA Realty after the 3 notices
};

/** Every contract, or only those in some subdivisions. `today` is for the 7 AM email's tests. */
export async function getContracts(filter: { projectIds?: string[]; today?: string } = {}): Promise<ContractRow[]> {
  const rows = await db
    .select({
      id: contracts.id,
      contractNo: contracts.contractNo,
      status: contracts.status,
      buyerId: buyers.id,
      buyerName: buyers.fullName,
      buyerPhone: buyers.phone,
      lotCode: lots.code,
      agentId: contracts.agentId,
      agentName: agents.fullName,
      price: contracts.totalPrice,
      penaltyRate: contracts.penaltyRate,
      reservedAt: contracts.reservedAt,
      reservationExpiresAt: contracts.reservationExpiresAt,
      forfeited: contracts.forfeited,
      siteSlug: projects.slug,
      balanceThrough: contracts.balanceThrough,
    })
    .from(contracts)
    .innerJoin(buyers, eq(buyers.id, contracts.buyerId))
    .innerJoin(lots, eq(lots.id, contracts.lotId))
    .innerJoin(projects, eq(projects.id, lots.projectId))
    .leftJoin(agents, eq(agents.id, contracts.agentId))
    .where(filter.projectIds ? inArray(lots.projectId, filter.projectIds) : undefined)
    .orderBy(desc(contracts.reservedAt));

  const ids = rows.map((r) => r.id);
  const [paid, pending, lines, co, notices] = await Promise.all([
    paidByContract(ids),
    pendingByContract(ids),
    linesByContract(ids),
    coBuyersByContract(ids),
    noticesByContract(ids),
  ]);
  const today = filter.today ?? todayInManila();

  return rows.map((r) => {
    const sched = labelLines(lines.get(r.id) ?? [], r.balanceThrough);
    const alloc = allocate(sched, paid.get(r.id) ?? 0, today);
    const open = r.status !== "CANCELLED";
    const next = open ? alloc.find((l) => l.state !== "PAID") : undefined;
    const paidSoFar = paid.get(r.id) ?? 0;
    const stands = standing(alloc, r.status);
    const reservationExpiresOn = r.reservationExpiresAt ? dateToDay(r.reservationExpiresAt) : null;
    const found = forfeitureCase({ status: r.status, reservationExpiresOn, lines: alloc, paid: paidSoFar, standing: stands }, today);
    return {
      id: r.id,
      contractNo: r.contractNo,
      status: r.status,
      buyerId: r.buyerId,
      buyerName: r.buyerName,
      coBuyerNames: (co.get(r.id) ?? []).map((b) => b.fullName),
      buyerPhone: r.buyerPhone,
      lotCode: r.lotCode,
      agentId: r.agentId,
      agentName: r.agentName,
      price: cents(r.price),
      total: alloc.reduce((s, l) => s + l.amount, 0),
      paid: paid.get(r.id) ?? 0,
      pending: pending.get(r.id) ?? 0,
      late: open ? alloc.filter((l) => l.state === "LATE").reduce((s, l) => s + l.amount - l.paid, 0) : 0,
      lateSince: open ? (alloc.find((l) => l.state === "LATE")?.dueOn ?? null) : null,
      penaltyRate: Number(r.penaltyRate),
      standing: stands,
      possession: r.status === "CANCELLED" ? null : possession(r.siteSlug, cents(r.price), paid.get(r.id) ?? 0),
      lines: alloc,
      next: next ? { label: next.label, dueOn: next.dueOn, amount: next.amount - next.paid } : null,
      reservedOn: dateToDay(r.reservedAt),
      reservationExpiresOn,
      forfeiture: forfeitureOf(found, notices.get(r.id) ?? [], today),
      forfeited: r.forfeited,
    };
  });
}

export type ContractDetail = Awaited<ReturnType<typeof getContract>>;

export async function getContract(id: string) {
  const [row] = await db
    .select({
      contract: contracts,
      buyer: buyers,
      lot: lots,
      block: blocks.name,
      agent: agents,
      site: { name: projects.name, location: projects.location, slug: projects.slug, ownerName: projects.ownerName },
    })
    .from(contracts)
    .innerJoin(buyers, eq(buyers.id, contracts.buyerId))
    .innerJoin(lots, eq(lots.id, contracts.lotId))
    .innerJoin(projects, eq(projects.id, lots.projectId))
    .leftJoin(blocks, eq(blocks.id, lots.blockId))
    .leftJoin(agents, eq(agents.id, contracts.agentId))
    .where(eq(contracts.id, id));
  if (!row) return null;

  const [paid, pending, lines, paymentRows, co, notices] = await Promise.all([
    paidByContract([id]),
    pendingByContract([id]),
    linesByContract([id]),
    getPayments({ contractId: id }),
    coBuyersByContract([id]),
    noticesByContract([id]),
  ]);
  const today = todayInManila();
  const c = row.contract;
  const schedule: AllocatedLine[] = allocate(labelLines(lines.get(id) ?? [], c.balanceThrough), paid.get(id) ?? 0, today);
  const stands = standing(schedule, c.status);
  const reservationExpiresOn = c.reservationExpiresAt ? dateToDay(c.reservationExpiresAt) : null;
  const found = forfeitureCase(
    { status: c.status, reservationExpiresOn, lines: schedule, paid: paid.get(id) ?? 0, standing: stands },
    today,
  );

  return {
    id: c.id,
    contractNo: c.contractNo,
    status: c.status,
    inquiryId: c.inquiryId,
    price: cents(c.totalPrice),
    cashDiscount: cents(c.cashDiscount),
    reservationFee: cents(c.reservationFee),
    downPayment: cents(c.downPayment),
    reservationInDownPayment: c.reservationInDownPayment,
    downPaymentMonths: c.downPaymentMonths,
    downPaymentInterestRate: Number(c.downPaymentInterestRate),
    termMonths: c.termMonths,
    balanceThrough: c.balanceThrough,
    interestRate: Number(c.interestRate),
    penaltyRate: Number(c.penaltyRate),
    monthly: cents(c.monthlyAmortization),
    reservedOn: dateToDay(c.reservedAt),
    reservationExpiresOn,
    taxes: {
      cgtPaidBy: c.cgtPaidBy as TaxParty | null,
      dstPaidBy: c.dstPaidBy as TaxParty | null,
      transferTaxPaidBy: c.transferTaxPaidBy as TaxParty | null,
      registrationFeesPaidBy: c.registrationFeesPaidBy as TaxParty | null,
    },
    cancelledAt: c.cancelledAt?.toISOString() ?? null,
    cancelReason: c.cancelReason,
    forfeited: c.forfeited,
    /** Every forfeiture notice sent and not withdrawn, oldest first (earlier cases too). */
    notices: notices.get(id) ?? [],
    forfeiture: forfeitureOf(found, notices.get(id) ?? [], today),
    refund: c.refundAmount !== null ? cents(c.refundAmount) : null,
    buyer: {
      id: row.buyer.id,
      fullName: row.buyer.fullName,
      phone: row.buyer.phone,
      email: row.buyer.email,
      address: row.buyer.address,
    },
    coBuyers: co.get(id) ?? [],
    lot: { id: row.lot.id, code: row.lot.code, block: row.block, area: Number(row.lot.area) },
    site: row.site,
    agent: row.agent ? { id: row.agent.id, fullName: row.agent.fullName } : null,
    schedule,
    standing: stands,
    possession:
      c.status === "CANCELLED"
        ? null
        : possession(
            row.site.slug,
            cents(c.totalPrice),
            paid.get(id) ?? 0,
            paymentRows.filter((p) => p.status === "VERIFIED"),
          ),
    paid: paid.get(id) ?? 0,
    pending: pending.get(id) ?? 0,
    payments: paymentRows,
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
  /** Newest first. agent: who sold it (brought the buyer in); null for an office sale. */
  contracts: { id: string; contractNo: string; lotCode: string; status: ContractStatus; agent: string | null }[];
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
      agent: agents.fullName,
    })
    .from(contracts)
    .innerJoin(lots, eq(lots.id, contracts.lotId))
    .leftJoin(agents, eq(agents.id, contracts.agentId))
    .orderBy(desc(contracts.reservedAt));
  const named = await db.select({ buyerId: contractBuyers.buyerId, contractId: contractBuyers.contractId }).from(contractBuyers);
  const isOn = (buyerId: string, d: (typeof deals)[number]) =>
    d.buyerId === buyerId || named.some((n) => n.buyerId === buyerId && n.contractId === d.id);
  return rows.map((b) => ({
    id: b.id,
    fullName: b.fullName,
    phone: b.phone,
    email: b.email,
    address: b.address,
    notes: b.notes,
    contracts: deals
      .filter((d) => isOn(b.id, d))
      .map((d) => ({ id: d.id, contractNo: d.contractNo, lotCode: d.lotCode, status: d.status, agent: d.agent })),
    createdAt: b.createdAt.toISOString(),
  }));
}

// ─────────────────────────── Payments ───────────────────────────

export type PaymentStatus = "PENDING" | "VERIFIED" | "VOID";

export type PaymentRow = {
  id: string;
  contractId: string;
  contractNo: string;
  lotCode: string;
  buyerName: string;
  receiptNo: string;
  amount: number; // centavos
  method: "CASH" | "BANK_TRANSFER" | "GCASH" | "CHECK" | "OTHER";
  referenceNo: string | null;
  paidOn: string; // YYYY-MM-DD
  notes: string | null;
  status: PaymentStatus;
  recordedBy: string | null;
  recordedById: string | null;
  recordedAt: string;
  verifiedBy: string | null;
  verifiedAt: string | null;
  voidedBy: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  /** A photo or PDF of the payment, if one was attached. */
  proofId: string | null;
};

/** Payments, newest first: all of them, or one contract's. */
export async function getPayments(filter: { contractId?: string; projectIds?: string[] } = {}): Promise<PaymentRow[]> {
  const recorder = alias(user, "recorder");
  const verifier = alias(user, "verifier");
  const voider = alias(user, "voider");
  const rows = await db
    .select({
      p: payments,
      contractNo: contracts.contractNo,
      lotCode: lots.code,
      buyerName: buyers.fullName,
      recordedBy: recorder.name,
      verifiedBy: verifier.name,
      voidedBy: voider.name,
    })
    .from(payments)
    .innerJoin(contracts, eq(contracts.id, payments.contractId))
    .innerJoin(lots, eq(lots.id, contracts.lotId))
    .innerJoin(buyers, eq(buyers.id, contracts.buyerId))
    .leftJoin(recorder, eq(recorder.id, payments.recordedById))
    .leftJoin(verifier, eq(verifier.id, payments.verifiedById))
    .leftJoin(voider, eq(voider.id, payments.voidedById))
    .where(
      and(
        filter.contractId ? eq(payments.contractId, filter.contractId) : undefined,
        filter.projectIds ? inArray(lots.projectId, filter.projectIds) : undefined,
      ),
    )
    .orderBy(desc(payments.paidAt), desc(payments.createdAt));
  const proofs = await proofsFor("payment", rows.map((x) => x.p.id));

  return rows.map(({ p, ...r }) => ({
    id: p.id,
    contractId: p.contractId,
    contractNo: r.contractNo,
    lotCode: r.lotCode,
    buyerName: r.buyerName,
    receiptNo: p.receiptNo,
    amount: cents(p.amount),
    method: p.method,
    referenceNo: p.referenceNo,
    paidOn: dateToDay(p.paidAt),
    notes: p.notes,
    status: p.voidedAt ? "VOID" : p.verifiedAt ? "VERIFIED" : "PENDING",
    recordedBy: r.recordedBy,
    recordedById: p.recordedById,
    recordedAt: p.createdAt.toISOString(),
    verifiedBy: r.verifiedBy,
    verifiedAt: p.verifiedAt?.toISOString() ?? null,
    voidedBy: r.voidedBy,
    voidedAt: p.voidedAt?.toISOString() ?? null,
    voidReason: p.voidReason,
    proofId: proofs.get(p.id) ?? null,
  }));
}

/** Payments recorded but not yet verified or voided: how many, and how much in centavos. */
export async function getWaitingPayments(projectIds?: string[]): Promise<{ count: number; amount: number }> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int`, total: sql<string>`coalesce(sum(${payments.amount}), 0)` })
    .from(payments)
    .innerJoin(contracts, eq(contracts.id, payments.contractId))
    .innerJoin(lots, eq(lots.id, contracts.lotId))
    .where(
      and(
        isNull(payments.verifiedAt),
        isNull(payments.voidedAt),
        projectIds ? inArray(lots.projectId, projectIds) : undefined,
      ),
    );
  return { count: row?.n ?? 0, amount: cents(row?.total ?? 0) };
}

/** Which contract a payment belongs to, or null when there's no such payment. */
export async function getPaymentContractId(paymentId: string): Promise<string | null> {
  const [row] = await db.select({ contractId: payments.contractId }).from(payments).where(eq(payments.id, paymentId));
  return row?.contractId ?? null;
}

/** The next official receipt number, guessed from the last one typed: "OR-0123" → "OR-0124". */
export async function suggestReceiptNo(): Promise<string> {
  const [last] = await db
    .select({ receiptNo: payments.receiptNo })
    .from(payments)
    .orderBy(desc(payments.createdAt))
    .limit(1);
  const m = last?.receiptNo.match(/^(.*?)(\d+)$/);
  if (!m) return "";
  // Receipts aren't always typed in order, so skip any number already used.
  const used = new Set(
    (
      await db
        .select({ receiptNo: payments.receiptNo })
        .from(payments)
        .where(like(payments.receiptNo, `${m[1]}%`))
    ).map((r) => r.receiptNo),
  );
  let n = Number(m[2]) + 1;
  while (used.has(`${m[1]}${String(n).padStart(m[2].length, "0")}`)) n++;
  return `${m[1]}${String(n).padStart(m[2].length, "0")}`;
}

/** Scheduled amounts still unpaid that fall due in the next `days` days, soonest first. */
export async function getUpcomingDue(projectIds?: string[], days = 7, limit = 6) {
  const today = todayInManila();
  const until = addDays(today, days);
  const open = (await getContracts({ projectIds })).filter((c) => c.status !== "CANCELLED" && c.status !== "COMPLETED");
  return open
    .flatMap((c) =>
      c.lines
        .filter((l) => l.state !== "PAID" && l.dueOn >= today && l.dueOn < until)
        .map((l) => ({
          contractId: c.id,
          buyer: c.buyerName,
          lot: c.lotCode,
          label: l.label,
          dueOn: l.dueOn,
          amount: l.amount - l.paid,
        })),
    )
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn))
    .slice(0, limit);
}
