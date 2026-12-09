// Reports: the numbers the office hands to the owner and the accountant. Each report is
// built from the same data the other pages use, so a figure here always matches there.
import "server-only";
import { desc, eq, inArray } from "drizzle-orm";
import { STATUS_LABEL } from "@/components/lots/lot-status";
import { db } from "@/db";
import { agents, blocks, buyers, contracts, lots, projects } from "@/db/schema";
import { CONTRACT_STATUS_LABEL } from "@/lib/contracts";
import { dateToDay, daysBetween, formatDayWithYear } from "@/lib/dates";
import { PAYMENT_METHOD_LABEL, PAYMENT_METHODS } from "@/lib/payments";
import type { ProjectRef } from "@/lib/project";
import type { Figure, Period, Report, ReportId, ReportTable } from "@/lib/reports";
import { getCommissions } from "@/lib/queries/commissions";
import { getContracts, getPayments } from "@/lib/queries/contracts";
import { getLotsPage } from "@/lib/queries/lots";

const cents = (s: string | null) => Math.round(Number(s ?? 0) * 100);
const within = (day: string | null | undefined, p: Period) => !!day && day >= p.from && day <= p.to;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0);

export function describePeriod(p: Period): string {
  if (p.preset === "all") return "all time";
  return p.from === p.to ? formatDayWithYear(p.from) : `${formatDayWithYear(p.from)} to ${formatDayWithYear(p.to)}`;
}

/** A report across the given subdivisions (every one when left out). */
export async function buildReport(id: ReportId, period: Period, today: string, only?: ProjectRef[]): Promise<Report> {
  const ids = only?.map((p) => p.id);
  switch (id) {
    case "sales":
      return salesReport(period, ids);
    case "collections":
      return collectionsReport(period, ids);
    case "receivables":
      return receivablesReport(today, ids);
    case "inventory":
      return inventoryReport(only);
    case "commissions":
      return commissionsReport(period, ids);
  }
}

// ─────────────────────────── Sales ───────────────────────────

async function salesReport(p: Period, ids?: string[]): Promise<Report> {
  const rows = await db
    .select({
      id: contracts.id,
      contractNo: contracts.contractNo,
      status: contracts.status,
      price: contracts.totalPrice,
      reservedAt: contracts.reservedAt,
      cancelledAt: contracts.cancelledAt,
      lotCode: lots.code,
      area: lots.area,
      site: projects.name,
      block: blocks.name,
      buyer: buyers.fullName,
      agent: agents.fullName,
    })
    .from(contracts)
    .innerJoin(lots, eq(lots.id, contracts.lotId))
    .innerJoin(projects, eq(projects.id, lots.projectId))
    .leftJoin(blocks, eq(blocks.id, lots.blockId))
    .innerJoin(buyers, eq(buyers.id, contracts.buyerId))
    .leftJoin(agents, eq(agents.id, contracts.agentId))
    .where(ids ? inArray(lots.projectId, ids) : undefined)
    .orderBy(desc(contracts.reservedAt));

  const made = rows.filter((r) => within(dateToDay(r.reservedAt), p));
  const kept = made.filter((r) => r.status !== "CANCELLED");
  const cancelled = rows.filter((r) => r.cancelledAt && within(dateToDay(r.cancelledAt), p));

  const byAgent = new Map<string, { sales: number; value: number; area: number }>();
  for (const r of kept) {
    const k = r.agent ?? "Direct sale (no agent)";
    const a = byAgent.get(k) ?? { sales: 0, value: 0, area: 0 };
    a.sales += 1;
    a.value += cents(r.price);
    a.area += Number(r.area);
    byAgent.set(k, a);
  }

  const figures: Figure[] = [
    { label: "Lots reserved or sold", value: kept.length, kind: "number", note: plural(made.length, "contract") + " made" },
    { label: "Sales value", value: sum(kept, (r) => cents(r.price)), kind: "money", note: "Selling price, not counting cancelled" },
    {
      label: "Cancelled",
      value: cancelled.length,
      kind: "number",
      note: cancelled.length ? `${plural(cancelled.length, "contract")} cancelled in this period` : "None in this period",
      danger: cancelled.length > 0,
    },
  ];

  const list: ReportTable = {
    id: "sales",
    title: "Contracts made",
    columns: [
      { key: "date", label: "Reserved", kind: "date" },
      { key: "contract", label: "Contract" },
      { key: "lot", label: "Lot" },
      { key: "site", label: "Subdivision" },
      { key: "block", label: "Block" },
      { key: "area", label: "Area (sq.m.)", kind: "area" },
      { key: "buyer", label: "Buyer" },
      { key: "agent", label: "Agent" },
      { key: "price", label: "Selling price", kind: "money" },
      { key: "status", label: "Status" },
    ],
    rows: made.map((r) => ({
      date: dateToDay(r.reservedAt),
      contract: r.contractNo,
      lot: r.lotCode,
      site: r.site,
      block: r.block,
      area: Number(r.area),
      buyer: r.buyer,
      agent: r.agent ?? "Direct sale",
      price: cents(r.price),
      status: CONTRACT_STATUS_LABEL[r.status],
    })),
    totals: { date: "Total, not cancelled", area: sum(kept, (r) => Number(r.area)), price: sum(kept, (r) => cents(r.price)) },
    empty: "No contracts were made in this period.",
  };

  const agentsTable: ReportTable = {
    id: "sales-by-agent",
    title: "By agent",
    columns: [
      { key: "agent", label: "Agent" },
      { key: "sales", label: "Lots", kind: "number" },
      { key: "area", label: "Area (sq.m.)", kind: "area" },
      { key: "value", label: "Sales value", kind: "money" },
    ],
    rows: [...byAgent]
      .sort((a, b) => b[1].value - a[1].value)
      .map(([agent, a]) => ({ agent, sales: a.sales, area: a.area, value: a.value })),
    totals: { agent: "Total", sales: kept.length, area: sum(kept, (r) => Number(r.area)), value: sum(kept, (r) => cents(r.price)) },
    empty: "No sales in this period.",
  };

  return {
    id: "sales",
    title: "Sales",
    summary: "Lots reserved in the period. A contract cancelled since is listed but not counted.",
    figures,
    tables: [agentsTable, list],
  };
}

// ─────────────────────────── Collections ───────────────────────────

async function collectionsReport(p: Period, ids?: string[]): Promise<Report> {
  const all = await getPayments({ projectIds: ids });
  const verified = all.filter((x) => x.status === "VERIFIED" && within(x.paidOn, p)).sort((a, b) => a.paidOn.localeCompare(b.paidOn));
  const waiting = all.filter((x) => x.status === "PENDING" && within(x.paidOn, p));
  const total = sum(verified, (x) => x.amount);

  const byMonth = new Map<string, { n: number; amount: number }>();
  for (const x of verified) {
    const k = x.paidOn.slice(0, 7);
    const m = byMonth.get(k) ?? { n: 0, amount: 0 };
    m.n += 1;
    m.amount += x.amount;
    byMonth.set(k, m);
  }

  const methodRows = PAYMENT_METHODS.map((m) => {
    const xs = verified.filter((x) => x.method === m);
    return { method: PAYMENT_METHOD_LABEL[m], receipts: xs.length, amount: sum(xs, (x) => x.amount) };
  }).filter((r) => r.receipts > 0);

  return {
    id: "collections",
    title: "Collections",
    summary: "Verified payments received in the period. Payments still waiting to be verified aren't counted.",
    figures: [
      { label: "Collected", value: total, kind: "money", note: plural(verified.length, "receipt") },
      {
        label: "Waiting to be verified",
        value: sum(waiting, (x) => x.amount),
        kind: "money",
        note: waiting.length ? `${plural(waiting.length, "receipt")}, not counted yet` : "Nothing waiting",
      },
      {
        label: "Average receipt",
        value: verified.length ? Math.round(total / verified.length) : 0,
        kind: "money",
      },
    ],
    tables: [
      {
        id: "collections-by-method",
        title: "By payment method",
        columns: [
          { key: "method", label: "Method" },
          { key: "receipts", label: "Receipts", kind: "number" },
          { key: "amount", label: "Amount", kind: "money" },
        ],
        rows: methodRows,
        totals: { method: "Total", receipts: verified.length, amount: total },
        empty: "No verified payments in this period.",
      },
      ...(byMonth.size > 1
        ? [
            {
              id: "collections-by-month",
              title: "By month",
              columns: [
                { key: "month", label: "Month" },
                { key: "receipts", label: "Receipts", kind: "number" as const },
                { key: "amount", label: "Amount", kind: "money" as const },
              ],
              rows: [...byMonth].map(([month, m]) => ({
                month: new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-PH", { month: "long", year: "numeric", timeZone: "UTC" }),
                receipts: m.n,
                amount: m.amount,
              })),
              totals: { month: "Total", receipts: verified.length, amount: total },
              empty: "",
            },
          ]
        : []),
      {
        id: "collections",
        title: "Receipts",
        columns: [
          { key: "date", label: "Paid", kind: "date" },
          { key: "receipt", label: "Receipt" },
          { key: "buyer", label: "Buyer" },
          { key: "lot", label: "Lot" },
          { key: "contract", label: "Contract" },
          { key: "method", label: "Method" },
          { key: "reference", label: "Reference" },
          { key: "amount", label: "Amount", kind: "money" },
        ],
        rows: verified.map((x) => ({
          date: x.paidOn,
          receipt: x.receiptNo,
          buyer: x.buyerName,
          lot: x.lotCode,
          contract: x.contractNo,
          method: PAYMENT_METHOD_LABEL[x.method],
          reference: x.referenceNo,
          amount: x.amount,
        })),
        totals: { date: "Total", amount: total },
        empty: "No verified payments in this period.",
      },
    ],
  };
}

// ─────────────────────────── Receivables ───────────────────────────

const BUCKETS = [
  ["d30", "1–30 days", 1, 30],
  ["d60", "31–60 days", 31, 60],
  ["d90", "61–90 days", 61, 90],
  ["d90p", "Over 90 days", 91, Infinity],
] as const;

async function receivablesReport(today: string, ids?: string[]): Promise<Report> {
  const open = (await getContracts({ projectIds: ids })).filter((c) => c.status === "RESERVED" || c.status === "ACTIVE");
  const rows = open
    .map((c) => {
      const aging: Record<string, number> = { d30: 0, d60: 0, d90: 0, d90p: 0 };
      for (const l of c.lines) {
        if (l.state !== "LATE") continue;
        const days = daysBetween(l.dueOn, today);
        const b = BUCKETS.find(([, , lo, hi]) => days >= lo && days <= hi);
        if (b) aging[b[0]] += l.amount - l.paid;
      }
      return { c, balance: c.total - c.paid, late: c.late, aging };
    })
    .sort((a, b) => b.late - a.late || b.balance - a.balance);

  const balance = sum(rows, (r) => r.balance);
  const late = sum(rows, (r) => r.late);
  const over90 = sum(rows, (r) => r.aging.d90p);
  const lateAccounts = rows.filter((r) => r.late > 0).length;

  return {
    id: "receivables",
    title: "Receivables",
    summary: "What buyers still owe, from verified payments. Late amounts are grouped by how long they've been overdue.",
    figures: [
      { label: "Still to collect", value: balance, kind: "money", note: plural(rows.length, "open contract") },
      {
        label: "Late",
        value: late,
        kind: "money",
        note: lateAccounts ? `${plural(lateAccounts, "account")} behind` : "Nobody is behind",
        danger: late > 0,
      },
      { label: "Late over 90 days", value: over90, kind: "money", danger: over90 > 0 },
    ],
    tables: [
      {
        id: "receivables",
        title: "Open contracts",
        columns: [
          { key: "buyer", label: "Buyer" },
          { key: "lot", label: "Lot" },
          { key: "contract", label: "Contract" },
          { key: "total", label: "Total to pay", kind: "money" },
          { key: "paid", label: "Paid", kind: "money" },
          { key: "balance", label: "Balance", kind: "money" },
          { key: "late", label: "Late", kind: "money" },
          ...BUCKETS.map(([key, label]) => ({ key, label, kind: "money" as const })),
        ],
        rows: rows.map((r) => ({
          buyer: r.c.buyerName,
          lot: r.c.lotCode,
          contract: r.c.contractNo,
          total: r.c.total,
          paid: r.c.paid,
          balance: r.balance,
          late: r.late,
          ...r.aging,
        })),
        totals: {
          buyer: "Total",
          total: sum(rows, (r) => r.c.total),
          paid: sum(rows, (r) => r.c.paid),
          balance,
          late,
          ...Object.fromEntries(BUCKETS.map(([k]) => [k, sum(rows, (r) => r.aging[k])])),
        },
        empty: "No open contracts. Nothing to collect.",
      },
    ],
  };
}

// ─────────────────────────── Inventory ───────────────────────────

async function inventoryReport(only?: ProjectRef[]): Promise<Report> {
  const data = await getLotsPage(only);
  const all = data?.lots ?? [];
  const price = (l: (typeof all)[number]) => (l.totalPrice ? cents(l.totalPrice) : 0);
  // Blocks are named within a subdivision ("01" in both), so each row is a subdivision's block.
  const blockKeys = [...new Set(all.map((l) => `${l.siteName}|${l.block ?? "—"}`))];

  const byBlock = blockKeys.map((key) => {
    const [site, block] = key.split("|");
    const ls = all.filter((l) => l.siteName === site && (l.block ?? "—") === block);
    const available = ls.filter((l) => l.status === "AVAILABLE");
    return {
      site,
      block: `Block ${block}`,
      lots: ls.length,
      available: available.length,
      reserved: ls.filter((l) => l.status === "RESERVED").length,
      sold: ls.filter((l) => l.status === "SOLD").length,
      hold: ls.filter((l) => l.status === "UNAVAILABLE").length,
      area: sum(ls, (l) => l.area),
      availableArea: sum(available, (l) => l.area),
      availableValue: sum(available, price),
    };
  });

  const available = all.filter((l) => l.status === "AVAILABLE");
  const unpriced = available.filter((l) => !l.totalPrice).length;
  const sold = all.filter((l) => l.status === "SOLD").length;
  const reserved = all.filter((l) => l.status === "RESERVED").length;

  return {
    id: "inventory",
    title: "Inventory",
    summary: `Every saleable lot in ${(data?.sites ?? []).map((s) => s.name).join(" and ") || "the subdivisions"}, by block.`,
    figures: [
      {
        label: "Available",
        value: available.length,
        kind: "number",
        note: `of ${all.length} lots, ${sum(available, (l) => l.area).toLocaleString("en-PH")} sq.m.`,
      },
      {
        label: "Available at list price",
        value: sum(available, price),
        kind: "money",
        note: unpriced ? `${plural(unpriced, "lot")} without a price not included` : "Every available lot is priced",
      },
      { label: "Reserved or sold", value: reserved + sold, kind: "number", note: `${reserved} reserved · ${sold} sold` },
    ],
    tables: [
      {
        id: "inventory-by-block",
        title: "By block",
        columns: [
          { key: "site", label: "Subdivision" },
          { key: "block", label: "Block" },
          { key: "lots", label: "Lots", kind: "number" },
          { key: "available", label: "Available", kind: "number" },
          { key: "reserved", label: "Reserved", kind: "number" },
          { key: "sold", label: "Sold", kind: "number" },
          { key: "hold", label: STATUS_LABEL.UNAVAILABLE, kind: "number" },
          { key: "area", label: "Area (sq.m.)", kind: "area" },
          { key: "availableValue", label: "Available value", kind: "money" },
        ],
        rows: byBlock,
        totals: {
          site: "Total",
          lots: all.length,
          available: available.length,
          reserved,
          sold,
          hold: sum(byBlock, (b) => b.hold),
          area: sum(all, (l) => l.area),
          availableValue: sum(available, price),
        },
        empty: "No lots yet. Run the seed first.",
      },
      {
        id: "inventory-available",
        title: "Available lots",
        columns: [
          { key: "lot", label: "Lot" },
          { key: "site", label: "Subdivision" },
          { key: "block", label: "Block" },
          { key: "area", label: "Area (sq.m.)", kind: "area" },
          { key: "perSqm", label: "Price per sq.m.", kind: "money" },
          { key: "price", label: "List price", kind: "money" },
        ],
        rows: available.map((l) => ({
          lot: l.code,
          site: l.siteName,
          block: l.block,
          area: l.area,
          perSqm: l.pricePerSqm ? cents(l.pricePerSqm) : null,
          price: l.totalPrice ? cents(l.totalPrice) : null,
        })),
        totals: { lot: "Total", area: sum(available, (l) => l.area), price: sum(available, price) },
        empty: "Every lot is reserved or sold.",
      },
    ],
  };
}

// ─────────────────────────── Commissions ───────────────────────────

async function commissionsReport(p: Period, ids?: string[]): Promise<Report> {
  const all = (await getCommissions({ projectIds: ids })).filter((c) => c.status !== "CANCELLED");
  const earned = all.filter((c) => within(c.eligibleOn, p) || (c.status === "PAID" && !c.eligibleOn && within(c.paidOn, p)));
  const paid = all.filter((c) => c.status === "PAID" && within(c.paidOn, p));
  const owed = all.filter((c) => c.status === "ELIGIBLE");

  const names = [...new Set([...earned, ...paid, ...owed].map((c) => c.agentName))].sort();
  const rows = names.map((agent) => {
    const mine = (xs: typeof all) => xs.filter((c) => c.agentName === agent);
    return {
      agent,
      earned: sum(mine(earned), (c) => c.amount),
      paid: sum(mine(paid), (c) => c.amount),
      owed: sum(mine(owed), (c) => c.amount),
    };
  });

  return {
    id: "commissions",
    title: "Commissions",
    summary: 'Commissions earned and paid out in the period. "Owed now" is everything ready to pay today, whenever it was earned.',
    figures: [
      { label: "Earned", value: sum(earned, (c) => c.amount), kind: "money", note: plural(earned.length, "commission") },
      { label: "Paid out", value: sum(paid, (c) => c.amount), kind: "money", note: plural(paid.length, "payout") },
      { label: "Owed now", value: sum(owed, (c) => c.amount), kind: "money", note: plural(owed.length, "commission") },
    ],
    tables: [
      {
        id: "commissions-by-agent",
        title: "By agent",
        columns: [
          { key: "agent", label: "Agent" },
          { key: "earned", label: "Earned", kind: "money" },
          { key: "paid", label: "Paid out", kind: "money" },
          { key: "owed", label: "Owed now", kind: "money" },
        ],
        rows,
        totals: {
          agent: "Total",
          earned: sum(earned, (c) => c.amount),
          paid: sum(paid, (c) => c.amount),
          owed: sum(owed, (c) => c.amount),
        },
        empty: "No commissions in this period.",
      },
      {
        id: "commissions-paid",
        title: "Payouts",
        columns: [
          { key: "date", label: "Paid", kind: "date" },
          { key: "agent", label: "Agent" },
          { key: "contract", label: "Contract" },
          { key: "lot", label: "Lot" },
          { key: "buyer", label: "Buyer" },
          { key: "reference", label: "Reference" },
          { key: "amount", label: "Amount", kind: "money" },
        ],
        rows: paid
          .sort((a, b) => (a.paidOn ?? "").localeCompare(b.paidOn ?? ""))
          .map((c) => ({
            date: c.paidOn,
            agent: c.role === "LEAD" ? `${c.agentName} (lead)` : c.agentName,
            contract: c.contractNo,
            lot: c.lotCode,
            buyer: c.buyerName,
            reference: c.reference,
            amount: c.amount,
          })),
        totals: { date: "Total", amount: sum(paid, (c) => c.amount) },
        empty: "No commissions were paid out in this period.",
      },
    ],
  };
}
