// Fills an empty Parcela database with made-up sales, so the system can be shown before real
// contracts are entered: buyers, contracts, payments, agents, inquiries, commissions and a
// calendar. Every name, phone number and receipt is invented. Dates are counted from the day
// you run it, so the dashboard, due dates and missed payments always look current.
//
//   npm run db:seed
//   npm run db:demo -- "a-password-for-the-demo-logins"
//
// It makes three logins, all with that password: admin@gmail.com (Admin), agent@gmail.com (a
// selling agent, Joanna Dela Cruz) and lead@gmail.com (her lead agent, Teresita Montano). Run
// it once, on a fresh database: it stops if the database already has contracts. Never run it
// on the real system.
import "dotenv/config";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { PLANS } from "../data/projects";
import { CUTOFF_HOUR } from "../data/terms";
import { syncCommission } from "../lib/commission-sync";
import { withDefaults } from "../lib/contract-defaults";
import { amountToStart, statusFromPaid } from "../lib/contracts";
import { addDays, dateToDay, dayToDate, daysBetween, todayInManila } from "../lib/dates";
import { nextStepOn } from "../lib/notices";
import { addMonths, buildSchedule } from "../lib/schedule";
import { db } from "./index";
import {
  agentProjects,
  agents,
  auditLogs,
  buyers,
  commissions,
  contractBuyers,
  contracts,
  events,
  forfeitureNotices,
  inquiries,
  installments,
  lots,
  payments,
  projects,
  reservationReports,
} from "./schema";

// The story below is written as of 29 Nov 2026 and moved forward to today.
const WRITTEN_ON = "2026-11-29";
const TODAY = todayInManila();
const SHIFT = daysBetween(WRITTEN_ON, TODAY);
const at = (day: string) => addDays(day, SHIFT);

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
const peso = (c: number) => (c / 100).toFixed(2);

const BUYERS = [
  "Grace Villanueva", "Carlo Mendoza", "Patricia Ramos", "Jerome Bautista", "Angelica Torres", "Ramon Aquino",
  "Celeste Navarro", "Paolo Fernandez", "Bea Santiago", "Miguel Castillo", "Hazel Domingo", "Vincent Garcia",
  "Rowena Pascual", "Dennis Ocampo", "Trisha Mercado", "Arnel Salazar", "Kimberly Uy", "Joel Dimaculangan",
  "Lorna Espiritu", "Nestor Villanueva", "Clarisse Robles", "Edgar Manalo", "Sheila Gatchalian", "Ronaldo Abad",
  "Maricel Yap", "Gilbert Soriano", "Aileen Fajardo", "Rodel Panganiban", "Jocelyn Tolentino", "Bernard Lacuesta",
  "Mylene Cortez", "Ariel Magbanua", "Charmaine Dizon", "Rey Belarmino", "Noel Catacutan", "Imelda Sarmiento",
];
// Selling agents first (the sales below point at them by position), then the lead agents.
// `lead` is the position of their lead agent; `sites` the subdivisions they work in.
type DemoAgent = {
  fullName: string;
  phone: string;
  email: string;
  login: boolean;
  role: "SELLING" | "LEAD";
  lead?: number;
  sites: string[];
};
const BOTH = ["costa-preciosa", "consolacion"];
const AGENTS: DemoAgent[] = [
  { fullName: "Joanna Dela Cruz", phone: "0917 552 1834", email: "agent@gmail.com", login: true, role: "SELLING", lead: 5, sites: BOTH },
  { fullName: "Rafael Gonzaga", phone: "0918 773 4410", email: "rafael@aaac.ph", login: false, role: "SELLING", sites: BOTH },
  { fullName: "Kristine Villareal", phone: "0927 118 9052", email: "kristine@aaac.ph", login: false, role: "SELLING", lead: 5, sites: BOTH },
  {
    fullName: "Mark Anthony Sison",
    phone: "0995 640 2271",
    email: "mark@aaac.ph",
    login: false,
    role: "SELLING",
    lead: 5,
    sites: ["costa-preciosa"],
  },
  { fullName: "Liezel Tan", phone: "0966 302 7719", email: "liezel@aaac.ph", login: false, role: "SELLING", lead: 6, sites: BOTH },
  { fullName: "Teresita Montano", phone: "0917 806 2215", email: "lead@gmail.com", login: true, role: "LEAD", sites: BOTH },
  { fullName: "Dante Villaflor", phone: "0928 415 6620", email: "dante@aaac.ph", login: false, role: "LEAD", sites: ["consolacion"] },
];
// Sample prices, for a subdivision without AAAC's list prices yet (centavos per sq.m.).
const RATE: Record<string, number> = { "costa-preciosa": 320000 };

// Sales: [subdivision, lot, reserved on, plan, agent, what happened]
// term: the standard down payment (6 months) then monthly; year: the down payment over 1 year;
// cash: a cash buyer, 5% off, the whole price paid when the hold ends.
type Plan = "term" | "cash" | "year";
// Reservations an admin let hold longer than the standard 15 days (30 at most).
const HELD_LONGER: Record<string, number> = { "CN-61": 25 };

const TERMS_BEFORE_DEC_MEETING = {
  reservationFee: 20000,
  reservationDays: 15,
  downPaymentPercent: 20,
  downPaymentMonths: 6,
  dpInterestRate: 0,
  interestRate: 0,
  penaltyRate: 0,
} as const;
// How many months the balance ran then: Consolacion's contracts mostly 12, Costa Preciosa's 24.
const TERM_BEFORE: Record<string, number> = { consolacion: 12, "costa-preciosa": 24 };

type Scenario = "ok" | "missed1" | "missed2" | "default" | "reserved" | "cancelled" | "unverified";
const SALES: [string, string, string, Plan, number, Scenario][] = [
  ["costa-preciosa", "466-A", "2025-12-06", "term", 0, "ok"],
  ["costa-preciosa", "466-B", "2025-12-18", "cash", 1, "ok"],
  ["costa-preciosa", "466-E", "2026-01-10", "term", 2, "ok"],
  ["costa-preciosa", "466-G", "2026-02-02", "term", 0, "ok"],
  ["costa-preciosa", "466-J", "2026-02-21", "term", 3, "default"],
  ["costa-preciosa", "466-K", "2026-03-14", "term", 1, "ok"],
  ["costa-preciosa", "466-M", "2026-03-29", "year", 4, "cancelled"],
  ["costa-preciosa", "466-MM", "2026-04-18", "term", 2, "ok"],
  ["costa-preciosa", "466-LL", "2026-05-09", "cash", 0, "ok"],
  ["costa-preciosa", "466-AA", "2026-06-13", "term", 1, "ok"],
  ["costa-preciosa", "466-BB", "2026-07-04", "year", 2, "ok"],
  ["costa-preciosa", "466-U", "2026-08-22", "term", 0, "unverified"],
  ["costa-preciosa", "466-Z", "2026-10-03", "term", 3, "ok"],
  ["costa-preciosa", "466-CC", "2026-11-18", "term", 0, "reserved"],
  ["consolacion", "CN-03", "2026-01-24", "term", 2, "ok"],
  ["consolacion", "CN-05", "2026-03-07", "term", 0, "ok"],
  ["consolacion", "CN-09", "2026-04-25", "term", 4, "ok"],
  ["consolacion", "CN-14", "2026-05-23", "term", 1, "missed2"],
  ["consolacion", "CN-20", "2026-06-27", "cash", 2, "ok"],
  ["consolacion", "CN-22", "2026-07-18", "term", 0, "ok"],
  ["consolacion", "CN-31", "2026-08-08", "year", 2, "ok"],
  ["consolacion", "CN-38", "2026-09-12", "term", 1, "ok"],
  ["consolacion", "CN-44", "2026-09-26", "term", 2, "missed1"],
  ["consolacion", "CN-52", "2026-10-17", "term", 0, "ok"],
  ["consolacion", "CN-61", "2026-11-05", "term", 4, "reserved"],
  ["consolacion", "CN-70", "2026-11-21", "term", 1, "reserved"],
  // Last month and this month, so the monthly top 5 has something to rank.
  ["costa-preciosa", "466-JJ", "2026-10-24", "term", 2, "ok"],
  ["consolacion", "CN-48", "2026-11-01", "term", 0, "ok"],
  ["consolacion", "CN-55", "2026-11-08", "term", 2, "ok"],
  ["costa-preciosa", "466-KK", "2026-11-12", "term", 3, "ok"],
  ["costa-preciosa", "466-GG", "2026-11-22", "term", 0, "reserved"],
  ["consolacion", "CN-36", "2026-11-25", "term", 2, "reserved"],
  ["costa-preciosa", "466-II", "2026-11-27", "cash", 3, "reserved"],
  ["consolacion", "CN-45", "2026-11-28", "year", 0, "reserved"],
  // Lapsed reservations, for the 3 notices: one with all 3 sent, one that ended yesterday.
  ["consolacion", "CN-27", "2026-10-28", "term", 1, "reserved"],
  ["consolacion", "CN-29", "2026-11-13", "term", 4, "reserved"],
];
// Forfeiture notices already sent: how many days ago, from the 1st. 466-J is the contract in
// default, with its 2nd notice due today; CN-27 has had all 3 and can be forfeited.
const NOTICES: [string, number[]][] = [
  ["466-J", [5]],
  ["CN-27", [16, 11, 6]],
];
// Two people buying one lot together: the fourth sale (466-G) adds Jerome's wife.
const CO_BUYER = { sale: 3, fullName: "Kristel Bautista", phone: "0919 448 2306", email: "kristel.bautista@gmail.com" };

const SOURCES = ["WALK_IN", "REFERRAL", "FACEBOOK", "PHONE_CALL", "OTHER"] as const;
type Kind = "SITE_VISIT" | "SIGNING" | "MEETING" | "OTHER";
const METHODS = ["BANK_TRANSFER", "GCASH", "CASH", "CHECK", "BANK_TRANSFER", "GCASH"] as const;

async function main() {
  const password = process.argv[2];
  if (!password || password.length < 8) {
    console.error('Give a password for the demo logins (8 characters or more):\n  npm run db:demo -- "a-password"');
    process.exit(1);
  }
  const projs = await db.select().from(projects);
  if (projs.length === 0) {
    console.error("No subdivisions yet. Run npm run db:seed first.");
    process.exit(1);
  }
  const [{ n }] = (await db.execute(sql`select count(*)::int as n from contracts`)).rows as { n: number }[];
  if (n > 0) {
    console.error(`This database already has ${n} contracts. The demo data goes on an empty database only.`);
    process.exit(1);
  }
  console.log(`Demo data as of ${TODAY}…`);

  const { auth } = await import("../lib/auth");
  // Logins: the office admin, a selling agent and a lead agent.
  const admin = await auth.api.createUser({ body: { name: "Andrea Lim", email: "admin@gmail.com", password, role: "admin" } });
  const adminId = admin.user.id;
  const agentIds: string[] = [];
  const userIds: (string | null)[] = [];
  for (const a of AGENTS) {
    const userId = a.login
      ? (await auth.api.createUser({ body: { name: a.fullName, email: a.email, password, role: "agent" } })).user.id
      : null;
    const [row] = await db
      .insert(agents)
      .values({ fullName: a.fullName, phone: a.phone, email: a.email, userId, role: a.role })
      .returning();
    agentIds.push(row.id);
    userIds.push(userId);
    await db.insert(agentProjects).values(
      a.sites.map((slug) => ({ agentId: row.id, projectId: projs.find((p) => p.slug === slug)!.id })),
    );
  }
  // Teams: each selling agent under their lead.
  for (const [i, a] of AGENTS.entries()) {
    if (a.lead !== undefined) await db.update(agents).set({ leadAgentId: agentIds[a.lead] }).where(eq(agents.id, agentIds[i]));
  }

  // Prices on every lot (a subdivision with AAAC's list prices keeps them, from the seed), and
  // title / tax declaration numbers.
  const projBySlug = new Map(projs.map((p) => [p.slug!, p]));
  const allLots = await db.select().from(lots).where(eq(lots.type, "SALEABLE"));
  let tct = 40211;
  for (const l of allLots) {
    const slug = projs.find((p) => p.id === l.projectId)!.slug!;
    const listed = l.totalPrice !== null;
    const perSqm = RATE[slug] ?? 300000;
    const total = Math.round((Number(l.area) * perSqm) / 10000) * 10000;
    await db
      .update(lots)
      .set({
        ...(listed ? {} : { pricePerSqm: peso(perSqm), totalPrice: peso(total) }),
        titleNo: `T-${tct++}`,
        taxDeclarationNo: `TD-${slug === "costa-preciosa" ? "26" : "27"}-${String(tct).slice(-4)}`,
      })
      .where(eq(lots.id, l.id));
  }

  const allPayments: { contractId: string; amount: number; paidOn: string; method: (typeof METHODS)[number]; verified: boolean }[] = [];
  const numbering: Record<string, number> = {};
  const made: { id: string; scenario: Scenario }[] = [];

  for (const [i, [slug, code, written, plan, agentIdx, scenario]] of SALES.entries()) {
    const reservedOn = at(written);
    const proj = projBySlug.get(slug);
    if (!proj) throw new Error(`No subdivision ${slug}. Run npm run db:seed first.`);
    const [lot] = await db.select().from(lots).where(and(eq(lots.projectId, proj.id), eq(lots.code, code)));
    if (!lot) throw new Error(`No lot ${code} in ${proj.name}.`);

    // AAAC's standard terms for the subdivision as they were when these sales were made, before
    // the 2nd meeting (₱20,000 held 15 days, 20% down over 6 months, the balance in-house, no
    // penalty). Contracts keep the terms they were signed with; new ones get today's.
    const std = { ...withDefaults(proj.contractDefaults, slug), ...TERMS_BEFORE_DEC_MEETING, termMonths: TERM_BEFORE[slug] ?? 24 };
    const listPrice = Math.round(Number(lot.totalPrice) * 100);
    const cashDiscount = plan === "cash" ? Math.round((listPrice * std.cashDiscountPercent) / 100) : 0;
    const price = listPrice - cashDiscount;
    const reservationFee = Math.round(std.reservationFee * 100);
    const downPayment =
      plan === "cash" ? reservationFee : Math.max(Math.round((price * std.downPaymentPercent) / 100), reservationFee);
    // The reservation holds the lot for the standard days (15), then the down payment is due.
    // One sale shows an admin giving a longer hold.
    const holdDays = HELD_LONGER[code] ?? std.reservationDays;
    const downPaymentFirstDue = addDays(reservedOn, holdDays);
    const downPaymentMonths = plan === "year" ? 12 : plan === "cash" ? 1 : std.downPaymentMonths;
    const termMonths = plan === "cash" ? 0 : std.termMonths;
    const terms = {
      price,
      reservationFee,
      reservationInDownPayment: plan === "cash" ? true : std.reservationInDownPayment,
      downPayment,
      downPaymentMonths,
      termMonths,
      interestRate: plan === "cash" ? 0 : std.interestRate,
      reservedOn,
      downPaymentFirstDue,
      balanceFirstDue: plan === "cash" ? downPaymentFirstDue : addMonths(downPaymentFirstDue, downPaymentMonths),
    };
    const schedule = buildSchedule(terms);
    const prefix = PLANS.find((p) => p.slug === slug)!.contractPrefix;
    numbering[prefix] = (numbering[prefix] ?? 0) + 1;
    const contractNo = `${prefix}-${String(numbering[prefix]).padStart(4, "0")}`;
    const name = BUYERS[i];
    const [first, last] = [name.split(" ")[0].toLowerCase(), name.split(" ").at(-1)!.toLowerCase()];
    const [buyer] = await db
      .insert(buyers)
      .values({
        fullName: name,
        phone: `09${17 + (i % 12)} ${String(Math.floor(rnd() * 900) + 100)} ${String(Math.floor(rnd() * 9000) + 1000)}`,
        email: `${first}.${last}@gmail.com`,
        address: pick(["Brgy. Poblacion, San Miguel, Iloilo", "Jaro, Iloilo City", "Mandurriao, Iloilo City", "Oton, Iloilo", "Pavia, Iloilo", "Sta. Barbara, Iloilo", "La Paz, Iloilo City"]),
        createdAt: dayToDate(reservedOn),
      })
      .returning();
    const [c] = await db
      .insert(contracts)
      .values({
        contractNo,
        lotId: lot.id,
        buyerId: buyer.id,
        agentId: agentIds[agentIdx],
        status: "RESERVED",
        totalPrice: peso(price),
        cashDiscount: peso(cashDiscount),
        reservationFee: peso(reservationFee),
        reservationInDownPayment: terms.reservationInDownPayment,
        downPayment: peso(downPayment),
        downPaymentMonths,
        termMonths,
        interestRate: terms.interestRate.toFixed(2),
        penaltyRate: std.penaltyRate.toFixed(2),
        monthlyAmortization: peso(schedule.monthly),
        reservedAt: dayToDate(reservedOn),
        reservationExpiresAt: dayToDate(downPaymentFirstDue),
        startDate: dayToDate(terms.balanceFirstDue),
        cgtPaidBy: std.cgtPaidBy,
        dstPaidBy: std.dstPaidBy,
        transferTaxPaidBy: std.transferTaxPaidBy,
        registrationFeesPaidBy: std.registrationFeesPaidBy,
        createdAt: dayToDate(reservedOn),
      })
      .returning();
    await db.insert(installments).values(
      schedule.lines.map((l) => ({ contractId: c.id, number: l.number, kind: l.kind, dueDate: dayToDate(l.dueOn), amountDue: peso(l.amount) })),
    );
    let buyerCount = 1;
    if (i === CO_BUYER.sale) {
      const [co] = await db
        .insert(buyers)
        .values({ fullName: CO_BUYER.fullName, phone: CO_BUYER.phone, email: CO_BUYER.email, address: buyer.address, createdAt: dayToDate(reservedOn) })
        .returning();
      await db.insert(contractBuyers).values({ contractId: c.id, buyerId: co.id, position: 2, createdAt: dayToDate(reservedOn) });
      buyerCount = 2;
    }
    await db.update(lots).set({ status: "RESERVED" }).where(eq(lots.id, lot.id));
    await db.insert(auditLogs).values([
      {
        actorId: adminId,
        action: "contract.created",
        entity: "contract",
        entityId: c.id,
        after: { contractNo, lot: code, price: peso(price), total: peso(schedule.total), ...(buyerCount > 1 ? { buyers: buyerCount } : {}) },
        createdAt: dayToDate(reservedOn),
      },
      { actorId: adminId, action: "lot.reserved", entity: "lot", entityId: lot.id, before: { status: "AVAILABLE" }, after: { status: "RESERVED", contract: contractNo }, createdAt: dayToDate(reservedOn) },
    ]);

    // Payments: every amount due by today, paid close to its due date, except what this sale misses.
    const due = schedule.lines.filter((l) => l.dueOn < TODAY);
    const skip = { missed1: 1, missed2: 2, default: 3 }[scenario as string] ?? 0;
    // A reservation still on hold has paid only its reservation fee.
    const payable =
      scenario === "reserved"
        ? due.filter((l) => l.kind === "RESERVATION")
        : scenario === "cancelled"
          ? []
          : due.slice(0, Math.max(due.length - skip, 0));
    for (const [k, l] of payable.entries()) {
      const paidOn = addDays(l.dueOn, Math.floor(rnd() * 6) - 3);
      const lastOne = k === payable.length - 1;
      allPayments.push({
        contractId: c.id,
        amount: l.amount,
        paidOn: paidOn >= TODAY ? addDays(TODAY, -1) : paidOn,
        method: pick(METHODS),
        verified: !(scenario === "unverified" && lastOne),
      });
    }
    made.push({ id: c.id, scenario });
  }

  // Receipts in date order, then each contract's status from what's been verified.
  allPayments.sort((a, b) => a.paidOn.localeCompare(b.paidOn));
  let receipt = 1041;
  for (const p of allPayments) {
    const [row] = await db
      .insert(payments)
      .values({
        contractId: p.contractId,
        receiptNo: `OR-${String(receipt++).padStart(5, "0")}`,
        amount: peso(p.amount),
        method: p.method,
        referenceNo:
          p.method === "BANK_TRANSFER"
            ? `BPI-${Math.floor(rnd() * 9e8) + 1e8}`
            : p.method === "GCASH"
              ? `${Math.floor(rnd() * 9e12) + 1e12}`
              : p.method === "CHECK"
                ? `CHK ${Math.floor(rnd() * 9e5) + 1e5}`
                : null,
        paidAt: new Date(`${p.paidOn}T${String(9 + Math.floor(rnd() * 7)).padStart(2, "0")}:${String(Math.floor(rnd() * 60)).padStart(2, "0")}:00+08:00`),
        recordedById: adminId,
        verifiedAt: p.verified ? new Date(`${p.paidOn}T17:00:00+08:00`) : null,
        verifiedById: p.verified ? adminId : null,
        createdAt: new Date(`${p.paidOn}T12:00:00+08:00`),
      })
      .returning();
    await db.insert(auditLogs).values({
      actorId: adminId,
      action: "payment.recorded",
      entity: "contract",
      entityId: p.contractId,
      after: { paymentId: row.id, receiptNo: row.receiptNo, amount: row.amount },
      createdAt: row.createdAt,
    });
  }

  for (const { id, scenario } of made) {
    const [c] = await db.select().from(contracts).where(eq(contracts.id, id));
    const lines = await db.select().from(installments).where(eq(installments.contractId, id));
    const cents = (x: string) => Math.round(Number(x) * 100);
    const total = lines.reduce((s, l) => s + cents(l.amountDue), 0);
    const toStart = amountToStart(lines.map((l) => ({ kind: l.kind, dueOn: dateToDay(l.dueDate), amount: cents(l.amountDue) })));
    const [{ paid }] = await db
      .select({ paid: sql<string>`coalesce(sum(${payments.amount}), 0)` })
      .from(payments)
      .where(and(eq(payments.contractId, id), isNotNull(payments.verifiedAt), isNull(payments.voidedAt)));
    let status: "RESERVED" | "ACTIVE" | "COMPLETED" | "CANCELLED" = statusFromPaid(cents(paid), total, toStart);
    if (scenario === "cancelled") status = "CANCELLED";
    const reservedOn = c.reservedAt.toISOString().slice(0, 10);
    const firstPaid = lines.find((l) => l.kind === "DOWN_PAYMENT" || l.kind === "BALANCE")?.dueDate ?? c.reservedAt;
    const transferred = c.contractNo === "CP-0002";
    await db
      .update(contracts)
      .set({
        status,
        ...(status === "CANCELLED"
          ? {
              cancelledAt: dayToDate(addDays(reservedOn, 34)),
              cancelledById: adminId,
              cancelReason: "Buyer withdrew before the down payment.",
              refundAmount: "0.00",
            }
          : {}),
        ...(status === "COMPLETED"
          ? {
              titleTransferStatus: transferred ? "TRANSFERRED" : "TAXES_PAID",
              deedSignedAt: firstPaid,
              ...(transferred ? { titleTransferredAt: dayToDate(at("2026-05-14")), newTitleNo: "T-118-2026000412" } : {}),
            }
          : {}),
      } as never)
      .where(eq(contracts.id, id));
    await db.update(lots).set({ status: status === "CANCELLED" ? "AVAILABLE" : status === "RESERVED" ? "RESERVED" : "SOLD" }).where(eq(lots.id, c.lotId));
    if (status === "ACTIVE" || status === "COMPLETED") {
      await db.insert(auditLogs).values({ actorId: adminId, action: "lot.sold", entity: "lot", entityId: c.lotId, after: { status: "SOLD", contract: c.contractNo }, createdAt: firstPaid });
    }
    if (status === "CANCELLED") {
      await db.insert(auditLogs).values({
        actorId: adminId,
        action: "lot.released",
        entity: "lot",
        entityId: c.lotId,
        before: { status: "RESERVED" },
        after: { status: "AVAILABLE" },
        createdAt: dayToDate(addDays(reservedOn, 34)),
      });
    }
    await db.transaction((tx) => syncCommission(tx, id, adminId));
  }

  // The notices, as the office would have sent them.
  const { getContracts } = await import("../lib/queries/contracts");
  const rows = await getContracts();
  for (const [code, daysAgo] of NOTICES) {
    const c = rows.find((r) => r.lotCode === code);
    if (!c?.forfeiture) continue;
    const f = c.forfeiture;
    const std = withDefaults(projs.find((p) => p.slug === SALES.find((s) => s[1] === code)![0])?.contractDefaults);
    const startedOn = c.standing.defaultSince ?? addDays(f.since, 1);
    let firstOn = "";
    for (const [k, ago] of daysAgo.entries()) {
      const number = (k + 1) as 1 | 2 | 3;
      const planned = addDays(TODAY, -ago);
      const issuedOn = planned < startedOn ? startedOn : planned;
      firstOn ||= issuedOn;
      const nextOn = nextStepOn(number, issuedOn, firstOn, std);
      const sentAt = new Date(`${issuedOn}T10:00:00+08:00`);
      await db.insert(forfeitureNotices).values({
        contractId: c.id,
        number,
        reason: f.reason,
        since: f.since,
        amountDue: peso(f.amount),
        missedPayments: f.missed,
        issuedOn,
        nextOn,
        delivery: number === 3 ? "REGISTERED_MAIL" : "HAND",
        issuedById: adminId,
        createdAt: sentAt,
      });
      await db.insert(auditLogs).values({
        actorId: adminId,
        action: "contract.notice_sent",
        entity: "contract",
        entityId: c.id,
        after: { number, reason: f.reason, amount: peso(f.amount), delivery: number === 3 ? "REGISTERED_MAIL" : "HAND", nextOn },
        createdAt: sentAt,
      });
    }
  }

  // A commission becomes ready on the day the down payment was paid, not the day this ran.
  await db.execute(sql`
    update commissions cm set eligible_at = (x.dp_due + interval '1 day')
    from (select contract_id, max(due_date) as dp_due from installments
          where kind in ('RESERVATION', 'DOWN_PAYMENT') group by contract_id) x
    where x.contract_id = cm.contract_id and cm.status = 'ELIGIBLE'
  `);

  // Older earned commissions paid out; a few still waiting.
  const earned = await db.select().from(commissions).where(eq(commissions.status, "ELIGIBLE")).orderBy(commissions.eligibleAt);
  for (const [k, cm] of earned.entries()) {
    if (k % 3 === 2) continue;
    const paidAt = new Date((cm.eligibleAt ?? new Date()).getTime() + 12 * 864e5);
    if (paidAt > dayToDate(TODAY)) continue;
    await db.update(commissions).set({ status: "PAID", paidAt, paymentReference: `CV-${String(100 + k)}` }).where(eq(commissions.id, cm.id));
  }

  // Inquiries: open leads with follow-up days around today, a few lost, and the ones that bought.
  const lotByCode = new Map((await db.select().from(lots)).map((l) => [l.code, l]));
  const LEADS: [string, number, "NEW" | "FOLLOWING_UP" | "LOST", string | null, (typeof SOURCES)[number], string | null, string][] = [
    ["Jasmine Lacson", 0, "FOLLOWING_UP", "2026-11-29", "FACEBOOK", "466-DD", "Asked about the 24-month terms. Site visit set for Saturday."],
    ["Roberto Cabrera", 1, "FOLLOWING_UP", "2026-11-28", "REFERRAL", "CN-25", "Referred by Ramon Aquino. Wants a corner lot near the main road."],
    ["Cristina Mabini", 2, "NEW", "2026-12-01", "WALK_IN", null, "Walked in at the site office. OFW, buying for her parents."],
    ["Allan Pineda", 0, "NEW", "2026-11-30", "PHONE_CALL", "466-FF", "Called about prices. Sent the price list on Viber."],
    ["Diane Fuentes", 2, "FOLLOWING_UP", "2026-12-03", "FACEBOOK", "CN-40", "Comparing with a subdivision in Oton. Follow up after payday."],
    ["Teodoro Lim", 1, "FOLLOWING_UP", "2026-11-26", "WALK_IN", "466-HH", "Ready to reserve once his loan is approved."],
    ["Melanie Corpuz", 4, "NEW", "2026-12-02", "FACEBOOK", null, "Messaged the page. Wants a lot under ₱400,000."],
    ["Francis Ilagan", 2, "FOLLOWING_UP", "2026-12-05", "REFERRAL", "CN-47", "Second site visit done. Deciding between two lots."],
    ["Shiela Marquez", 0, "LOST", null, "PHONE_CALL", "466-N", "Bought elsewhere, closer to work."],
    ["Jonathan Uy", 3, "LOST", null, "FACEBOOK", null, "Budget too low for the current price list."],
    ["Erlinda Santos", 1, "NEW", "2026-12-04", "OTHER", null, "Saw the tarpaulin on the highway."],
    ["Kevin Dumalagan", 2, "FOLLOWING_UP", "2026-11-27", "WALK_IN", "CN-58", "Asked for a quote with 12-month terms."],
    // Ready for the office: agents bring leads, the office takes the fee and reserves (Dec 2026).
    ["Nora Villamor", 0, "FOLLOWING_UP", "2026-11-29", "WALK_IN", "CN-41", "Ready to reserve the corner lot. Coming to the office to pay the ₱15,000."],
  ];
  for (const [i, [clientName, agentIdx, status, followUpOn, source, lotCode, notes]] of LEADS.entries()) {
    await db.insert(inquiries).values({
      clientName,
      agentId: agentIds[agentIdx],
      status,
      followUpOn: followUpOn ? at(followUpOn) : null,
      source,
      lotId: lotCode ? (lotByCode.get(lotCode)?.id ?? null) : null,
      phone: `09${17 + (i % 9)} ${String(300 + i * 37).slice(0, 3)} ${String(4100 + i * 271).slice(0, 4)}`,
      notes,
      createdAt: dayToDate(addDays(TODAY, -(3 + i * 6))),
    });
  }
  // The sales that came from inquiries.
  for (const { id } of made) {
    if (rnd() < 0.5) continue;
    const [c] = await db.select().from(contracts).where(eq(contracts.id, id));
    const [b] = await db.select().from(buyers).where(eq(buyers.id, c.buyerId));
    const [inq] = await db
      .insert(inquiries)
      .values({
        clientName: b.fullName,
        agentId: c.agentId!,
        status: c.status === "CANCELLED" ? "LOST" : "RESERVED",
        source: pick(SOURCES),
        lotId: c.lotId,
        phone: b.phone,
        createdAt: new Date(c.reservedAt.getTime() - 9 * 864e5),
      })
      .returning();
    await db.update(contracts).set({ inquiryId: inq.id }).where(eq(contracts.id, id));
  }

  // Calendar: site visits, signings and meetings around today.
  const EVENTS: [string, Kind, string, string | null, string | null, number | null, boolean, string | null][] = [
    ["Site visit with Jasmine Lacson", "SITE_VISIT", "2026-11-29", "09:00", "10:30", 0, false, "Costa Preciosa site office"],
    ["Contract signing: CN-0012", "SIGNING", "2026-12-02", "14:00", "15:00", 1, false, "AAA Realty office, Iloilo City"],
    ["Weekly sales meeting", "MEETING", "2026-11-30", "08:30", "09:30", null, true, "AAA Realty office, Iloilo City"],
    ["Weekly sales meeting", "MEETING", "2026-11-23", "08:30", "09:30", null, true, "AAA Realty office, Iloilo City"],
    ["Weekly sales meeting", "MEETING", "2026-11-16", "08:30", "09:30", null, true, "AAA Realty office, Iloilo City"],
    ["Weekly sales meeting", "MEETING", "2026-11-09", "08:30", "09:30", null, true, "AAA Realty office, Iloilo City"],
    ["Site visit with Francis Ilagan", "SITE_VISIT", "2026-12-05", "10:00", "11:00", 2, false, "Consolacion"],
    ["Tripping: Cabrera family", "SITE_VISIT", "2026-11-28", "15:00", "16:30", 1, false, "Consolacion"],
    ["Deed signing: CP-0009", "SIGNING", "2026-11-18", "10:00", "11:00", 0, false, "Notary, Iloilo City"],
    ["Open house weekend", "OTHER", "2026-11-14", null, null, null, true, "Both sites"],
    ["Site visit with Kevin Dumalagan", "SITE_VISIT", "2026-11-25", "13:30", "14:30", 2, false, "Consolacion"],
    ["Bank partner briefing", "MEETING", "2026-11-11", "14:00", "15:30", null, true, "Iloilo City"],
    ["Site visit with Teodoro Lim", "SITE_VISIT", "2026-12-01", "09:30", "10:30", 1, false, "Costa Preciosa"],
    ["Road survey, Block 05", "OTHER", "2026-12-08", "08:00", "12:00", null, true, "Consolacion"],
  ];
  for (const [title, kind, day, startTime, endTime, agentIdx, forEveryone, place] of EVENTS) {
    await db.insert(events).values({
      title,
      kind,
      day: at(day),
      startTime,
      endTime,
      agentId: agentIdx === null ? null : agentIds[agentIdx],
      forEveryone,
      place,
      createdById: adminId,
    });
  }

  // Reservations agents reported from their phones, waiting for the office: one today, and
  // one sent last night after the 9 PM cut-off, so it counts for today. Today's fee. Only where
  // agents may report (off at AAAC since Dec 2026: agents bring leads, the office reserves).
  const todayAt = new Date(`${TODAY}T10:30:00+08:00`);
  const REPORTS: [number, string, string, string, string, Date, string | null][] = [
    // [agent, lot, buyer, phone, receipt, reported at, notes]
    [0, "CN-41", "Nora Villamor", "0917 284 5531", "AR-2291", todayAt < new Date() ? todayAt : new Date(Date.now() - 5 * 60e3), "Paid cash at the site office. Wants the corner lot."],
    [5, "CN-23", "Jun Paredes", "0928 610 4472", "AR-3107", new Date(`${addDays(TODAY, -1)}T21:15:00+08:00`), null],
  ];
  for (const [agentIdx, code, buyerName, buyerPhone, receiptNo, reportedAt, notes] of REPORTS) {
    const lot = lotByCode.get(code);
    const reportedById = userIds[agentIdx];
    if (!lot || lot.status !== "AVAILABLE" || !reportedById) continue;
    if (!projs.find((p) => p.id === lot.projectId)?.agentsReport) continue;
    const late =
      Number(reportedAt.toLocaleString("en-US", { timeZone: "Asia/Manila", hour: "numeric", hourCycle: "h23" })) >= CUTOFF_HOUR;
    const site = projs.find((p) => p.id === lot.projectId);
    const fee = withDefaults(site?.contractDefaults, site?.slug).reservationFee.toFixed(2);
    const countsOn = late ? addDays(todayInManila(reportedAt), 1) : todayInManila(reportedAt);
    const [r] = await db
      .insert(reservationReports)
      .values({
        agentId: agentIds[agentIdx],
        lotId: lot.id,
        buyerName,
        buyerPhone,
        receiptNo,
        amount: fee,
        method: "CASH",
        notes,
        reportedById,
        countsOn,
        createdAt: reportedAt,
      })
      .returning();
    await db.update(lots).set({ status: "RESERVED" }).where(eq(lots.id, lot.id));
    await db.insert(auditLogs).values([
      {
        actorId: reportedById,
        action: "reservation.reported",
        entity: "reservation_report",
        entityId: r.id,
        after: { lot: code, buyer: buyerName, receiptNo, amount: fee, countsOn },
        createdAt: reportedAt,
      },
      {
        actorId: reportedById,
        action: "lot.held_for_report",
        entity: "lot",
        entityId: lot.id,
        before: { status: "AVAILABLE" },
        after: { status: "RESERVED", agent: AGENTS[agentIdx].fullName, buyer: buyerName },
        createdAt: reportedAt,
      },
    ]);
  }

  const contractsByStatus = (await db.execute(sql`select status, count(*)::int as n from contracts group by status order by status`)).rows;
  console.log("Contracts:", Object.fromEntries(contractsByStatus.map((r) => [r.status, r.n])));
  console.log(`Payments: ${allPayments.length}. Logins: admin@gmail.com (Admin), agent@gmail.com (agent), lead@gmail.com (lead agent).`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
