// Parcela database schema (Phase 1: inventory, agents, buyers, inquiries, sales, accounting)
//
// Rules:
// - Money is numeric(14, 2), never a float. Drizzle returns numeric columns as strings,
//   so do money math with integers (centavos) or a decimal library, not JS floats.
// - Financial records are never deleted. Payments are voided, contracts are cancelled.
// - Installment status (Paid / Partial / Due / Past Due) is computed from payments, not stored.
// - Login tables (users, sessions, accounts) live in auth-schema.ts and are re-exported here.
import { createId } from "@paralleldrive/cuid2";
import { relations, sql } from "drizzle-orm";
import {
  boolean,
  customType,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { user } from "./auth-schema";
import type { ContractDefaults } from "../lib/contract-defaults";

export * from "./auth-schema";

const id = () => text("id").primaryKey().$defaultFn(() => createId());
const money = (name: string) => numeric(name, { precision: 14, scale: 2 });
const sqm = (name: string) => numeric(name, { precision: 12, scale: 3 });
const percent = (name: string) => numeric(name, { precision: 5, scale: 2 });
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

// ─────────────────────────── Inventory ───────────────────────────

export const projects = pgTable("projects", {
  id: id(),
  name: text("name").notNull().unique(),
  // Links this project to its plan in src/data/projects.ts. Set by the seed; never changes.
  slug: text("slug").unique(),
  location: text("location"),
  grossArea: sqm("gross_area").notNull(),
  notes: text("notes"),
  // Who signs receipts as the owner, set on the Settings page. Empty leaves a blank line to sign.
  ownerName: text("owner_name"),
  // Where the plan sits on the satellite map: the plan's centre, and how far it is turned
  // from north (degrees, clockwise). Filled by the seed from MAP_PLACEMENT.
  mapLat: numeric("map_lat", { precision: 10, scale: 7 }),
  mapLng: numeric("map_lng", { precision: 10, scale: 7 }),
  mapRotation: numeric("map_rotation", { precision: 6, scale: 2 }).notNull().default("0"),
  // The standard terms a new contract starts from, set on the Settings page.
  // Empty until someone saves them; until then the app uses DEFAULT_TERMS (src/data/terms.ts).
  contractDefaults: jsonb("contract_defaults").$type<Partial<ContractDefaults>>(),
  // Agents see this subdivision and can sell in it. Off while it's being set up: only the
  // office sees it then (Costa Preciosa, until AAAC opens it after Consolacion).
  openToAgents: boolean("open_to_agents").notNull().default(true),
  // Agents may report reservations they collected. Off (AAAC, Dec 2026): agents bring leads, the office reserves.
  agentsReport: boolean("agents_report").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const blocks = pgTable(
  "blocks",
  {
    id: id(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id),
    name: text("name").notNull(), // "1", "2A", "2B", "3", "4"
    area: sqm("area").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("blocks_project_name_key").on(t.projectId, t.name)],
);

export const lotType = pgEnum("lot_type", ["SALEABLE", "ROAD_RIGHT_OF_WAY", "EASEMENT", "EXCLUDED"]);

// UNAVAILABLE = on hold, removed from the plan, or not for sale
export const lotStatus = pgEnum("lot_status", ["AVAILABLE", "RESERVED", "SOLD", "UNAVAILABLE"]);

export const lots = pgTable(
  "lots",
  {
    id: id(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id),
    blockId: text("block_id").references(() => blocks.id), // null for roads, easements, excluded areas
    code: text("code").notNull(), // "466-A"
    type: lotType("type").notNull().default("SALEABLE"),
    status: lotStatus("status").notNull().default("AVAILABLE"),
    area: sqm("area").notNull(),
    pricePerSqm: money("price_per_sqm"),
    totalPrice: money("total_price"),
    titleNo: text("title_no"), // TCT number of this lot's title, if separately titled
    taxDeclarationNo: text("tax_declaration_no"),
    geometry: jsonb("geometry"), // GeoJSON polygon for the lot map (Phase 2)
    notes: text("notes"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("lots_project_code_key").on(t.projectId, t.code),
    index("lots_status_idx").on(t.status),
  ],
);

// ─────────────────────────── People ───────────────────────────

// A selling agent finds buyers and earns the selling commission. A lead agent heads a team of
// selling agents and earns an override on every sale their team makes.
export const agentRole = pgEnum("agent_role", ["SELLING", "LEAD"]);

export const agents = pgTable("agents", {
  id: id(),
  // The agent's login account. Empty until an admin creates a login for this agent.
  userId: text("user_id")
    .unique()
    .references(() => user.id),
  fullName: text("full_name").notNull(),
  phone: text("phone"),
  email: text("email").unique(),
  role: agentRole("role").notNull().default("SELLING"),
  // A selling agent's lead agent, if they're on a team. Always a lead agent; leads have none.
  leadAgentId: text("lead_agent_id").references((): AnyPgColumn => agents.id),
  // This agent's own rate, e.g. 5.00 = 5%. Leave empty to use the commission rule's rate:
  // for a selling agent their selling rate, for a lead agent their override on team sales.
  commissionRate: percent("commission_rate"),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// Which subdivisions an agent works in, set by an admin. An agent sees and sells only these.
export const agentProjects = pgTable(
  "agent_projects",
  {
    agentId: text("agent_id")
      .notNull()
      .references(() => agents.id),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.agentId, t.projectId] }), index("agent_projects_project_idx").on(t.projectId)],
);

// Buyers are records only. They never log in.
export const buyers = pgTable("buyers", {
  id: id(),
  fullName: text("full_name").notNull(),
  phone: text("phone"),
  email: text("email"),
  address: text("address"),
  notes: text("notes"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const inquiryStatus = pgEnum("inquiry_status", ["NEW", "FOLLOWING_UP", "RESERVED", "LOST"]);

// Where the client heard about Costa Preciosa. Empty = not asked.
export const inquirySource = pgEnum("inquiry_source", ["WALK_IN", "REFERRAL", "FACEBOOK", "PHONE_CALL", "OTHER"]);

export const inquiries = pgTable(
  "inquiries",
  {
    id: id(),
    agentId: text("agent_id")
      .notNull()
      .references(() => agents.id),
    lotId: text("lot_id").references(() => lots.id),
    clientName: text("client_name").notNull(),
    phone: text("phone"),
    status: inquiryStatus("status").notNull().default("NEW"),
    source: inquirySource("source"),
    // The day the agent plans to contact the client next (a calendar day in Manila).
    followUpOn: date("follow_up_on", { mode: "string" }),
    notes: text("notes"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("inquiries_agent_status_idx").on(t.agentId, t.status),
    index("inquiries_follow_up_idx").on(t.followUpOn),
  ],
);

// ─────────────────────────── Sales ───────────────────────────

// RESERVED = reservation fee paid · ACTIVE = paying installments · COMPLETED = fully paid
export const contractStatus = pgEnum("contract_status", ["RESERVED", "ACTIVE", "COMPLETED", "CANCELLED"]);

// Who shoulders a tax or fee. Empty (null) = not agreed yet.
export const taxParty = pgEnum("tax_party", ["SELLER", "BUYER", "SHARED"]);

// How the balance after the down payment is paid: a Pag-IBIG or bank loan (paid in one go once
// approved), or in-house (to AAAC, monthly or in one payment).
export const balanceThrough = pgEnum("balance_through", ["PAG_IBIG", "BANK", "IN_HOUSE"]);

// Closing steps after full payment, in order.
export const titleTransferStatus = pgEnum("title_transfer_status", [
  "NOT_STARTED",
  "DEED_SIGNED", // Deed of Absolute Sale signed and notarized
  "TAXES_PAID", // CGT/DST paid, BIR issued the CAR/eCAR, transfer tax paid
  "SUBMITTED_TO_REGISTRY", // documents filed with the Registry of Deeds
  "TRANSFERRED", // new title issued in the buyer's name
]);

export const contracts = pgTable(
  "contracts",
  {
    id: id(),
    contractNo: text("contract_no").notNull().unique(),
    lotId: text("lot_id")
      .notNull()
      .references(() => lots.id),
    buyerId: text("buyer_id")
      .notNull()
      .references(() => buyers.id),
    agentId: text("agent_id").references(() => agents.id),
    // The inquiry this sale came from, if any.
    inquiryId: text("inquiry_id").references(() => inquiries.id),
    status: contractStatus("status").notNull().default("RESERVED"),
    totalPrice: money("total_price").notNull(), // what the buyer pays, after any cash discount
    // Taken off the list price because the buyer pays in cash (all at once).
    cashDiscount: money("cash_discount").notNull().default("0"),
    reservationFee: money("reservation_fee").notNull().default("0"),
    downPayment: money("down_payment").notNull().default("0"),
    // Does the reservation fee count as part of the down payment? (Either way it counts
    // toward the price.)
    reservationInDownPayment: boolean("reservation_in_down_payment").notNull().default(true),
    downPaymentMonths: integer("down_payment_months").notNull().default(1), // DP spread over this many months
    // % per month on the down payment still owed, in equal monthly payments (Consolacion: 1% when
    // spread over more than 12 months). 0 = none.
    downPaymentInterestRate: percent("down_payment_interest_rate").notNull().default("0"),
    // Empty on contracts made before AAAC chose between Pag-IBIG, bank and in-house: paid in-house.
    balanceThrough: balanceThrough("balance_through"),
    termMonths: integer("term_months").notNull().default(0), // 0 = balance paid in one go
    interestRate: percent("interest_rate").notNull().default("0"), // annual %
    penaltyRate: percent("penalty_rate").notNull().default("0"), // % per month late
    monthlyAmortization: money("monthly_amortization").notNull().default("0"),
    reservedAt: timestamp("reserved_at", { withTimezone: true }).notNull().defaultNow(),
    reservationExpiresAt: timestamp("reservation_expires_at", { withTimezone: true }),
    startDate: timestamp("start_date", { withTimezone: true }),

    // Taxes and fees: who pays, as agreed in the contract
    cgtPaidBy: taxParty("cgt_paid_by"), // Capital Gains Tax
    dstPaidBy: taxParty("dst_paid_by"), // Documentary Stamp Tax
    transferTaxPaidBy: taxParty("transfer_tax_paid_by"),
    registrationFeesPaidBy: taxParty("registration_fees_paid_by"),

    // Closing and title transfer (after full payment)
    titleTransferStatus: titleTransferStatus("title_transfer_status").notNull().default("NOT_STARTED"),
    deedSignedAt: timestamp("deed_signed_at", { withTimezone: true }),
    titleTransferredAt: timestamp("title_transferred_at", { withTimezone: true }),
    newTitleNo: text("new_title_no"), // title number issued in the buyer's name

    // Cancellation is always a manual, approved step, never automatic.
    // Installment buyers are protected by the Maceda Law (RA 6552): grace periods and,
    // after 2+ years of payments, a refund (cash surrender value) of part of what they paid.
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelledById: text("cancelled_by_id"), // user who approved it (linked after auth is added)
    cancelReason: text("cancel_reason"),
    refundAmount: money("refund_amount"),
    // Cancelled by AAAC after the 3 notices, not by the buyer: the payments already made are kept.
    forfeited: boolean("forfeited").notNull().default(false),

    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("contracts_status_idx").on(t.status),
    // A lot can have only one contract that isn't cancelled. The database itself refuses a
    // second reservation, even if two people click "Reserve" on the same lot at the same time.
    uniqueIndex("contracts_one_open_per_lot")
      .on(t.lotId)
      .where(sql`${t.status} <> 'CANCELLED'`),
  ],
);

// More than one buyer on a contract (a couple, siblings, a parent and child). The first
// buyer stays on the contract itself (contracts.buyer_id) and is the one Parcela uses for
// lists and receipts; this holds the others, in the order they're named on the contract.
export const contractBuyers = pgTable(
  "contract_buyers",
  {
    contractId: text("contract_id")
      .notNull()
      .references(() => contracts.id),
    buyerId: text("buyer_id")
      .notNull()
      .references(() => buyers.id),
    position: integer("position").notNull(), // 2, 3, …: the main buyer is 1
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.contractId, t.buyerId] }), index("contract_buyers_buyer_idx").on(t.buyerId)],
);

// Before AAAC takes a lot back it sends the buyer 3 notices (meeting with AAAC, Dec 2026): when a
// reservation lapsed, or when a paying contract is in default. Each letter is kept as it was sent.
export const noticeReason = pgEnum("notice_reason", ["RESERVATION_LAPSED", "PAYMENTS_MISSED"]);
export const noticeDelivery = pgEnum("notice_delivery", ["HAND", "REGISTERED_MAIL", "COURIER", "MESSAGE"]);

export const forfeitureNotices = pgTable(
  "forfeiture_notices",
  {
    id: id(),
    contractId: text("contract_id")
      .notNull()
      .references(() => contracts.id),
    number: integer("number").notNull(), // 1, 2, 3
    reason: noticeReason("reason").notNull(),
    // The day the trouble began: the hold's last day, or the oldest missed due day. It ties the
    // 3 notices together. A buyer who catches up and falls behind again has a new day, so the
    // count starts over from the 1st notice.
    since: date("since", { mode: "string" }).notNull(),
    // What the letter says, as of the day it was sent.
    amountDue: money("amount_due").notNull(),
    missedPayments: integer("missed_payments"), // only for PAYMENTS_MISSED
    issuedOn: date("issued_on", { mode: "string" }).notNull(),
    // The day the next step may happen (the next notice, or forfeiting after the 3rd).
    // The buyer has until the day before to pay.
    nextOn: date("next_on", { mode: "string" }).notNull(),
    delivery: noticeDelivery("delivery").notNull(),
    issuedById: text("issued_by_id").notNull(),
    // Never deleted: a notice recorded by mistake is withdrawn.
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
    withdrawnById: text("withdrawn_by_id"),
    createdAt: createdAt(),
  },
  (t) => [
    index("forfeiture_notices_contract_idx").on(t.contractId),
    // Each notice goes out once, even if two people click at the same time.
    uniqueIndex("forfeiture_notices_once").on(t.contractId, t.since, t.number).where(sql`withdrawn_at is null`),
  ],
);

// ─────────────────────────── Accounting ───────────────────────────

// What a scheduled amount is for. BALANCE = the rest of the price in one payment (spot cash).
export const installmentKind = pgEnum("installment_kind", ["RESERVATION", "DOWN_PAYMENT", "MONTHLY", "BALANCE"]);

export const installments = pgTable(
  "installments",
  {
    id: id(),
    contractId: text("contract_id")
      .notNull()
      .references(() => contracts.id),
    number: integer("number").notNull(), // 1..n, in the order they fall due
    kind: installmentKind("kind").notNull().default("MONTHLY"),
    dueDate: timestamp("due_date", { withTimezone: true }).notNull(),
    amountDue: money("amount_due").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("installments_contract_number_key").on(t.contractId, t.number),
    index("installments_due_date_idx").on(t.dueDate),
  ],
);

export const paymentMethod = pgEnum("payment_method", ["CASH", "BANK_TRANSFER", "GCASH", "CHECK", "OTHER"]);

export const payments = pgTable(
  "payments",
  {
    id: id(),
    contractId: text("contract_id")
      .notNull()
      .references(() => contracts.id),
    receiptNo: text("receipt_no").notNull().unique(),
    amount: money("amount").notNull(),
    method: paymentMethod("method").notNull(),
    referenceNo: text("reference_no"),
    paidAt: timestamp("paid_at", { withTimezone: true }).notNull(),
    notes: text("notes"),
    recordedById: text("recorded_by_id"), // user who entered it (linked after auth is added)

    // A payment counts toward the buyer's balance only after accounting verifies it.
    // Unverified = verifiedAt is empty.
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    verifiedById: text("verified_by_id"),

    // Never delete a payment; void it (with a reason) so the history stays complete.
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedById: text("voided_by_id"),
    voidReason: text("void_reason"),
    createdAt: createdAt(),
  },
  (t) => [index("payments_contract_paid_at_idx").on(t.contractId, t.paidAt)],
);

// ─────────────────────────── Reservations reported by agents ───────────────────────────

// An agent collects the reservation fee in the field and reports it from their phone. The lot
// is held at once, so no one else can sell it, until the office confirms (makes the contract)
// or rejects the report (the lot goes back on sale).
export const reportStatus = pgEnum("reservation_report_status", ["PENDING", "CONFIRMED", "REJECTED"]);

export const reservationReports = pgTable(
  "reservation_reports",
  {
    id: id(),
    agentId: text("agent_id")
      .notNull()
      .references(() => agents.id),
    lotId: text("lot_id")
      .notNull()
      .references(() => lots.id),
    inquiryId: text("inquiry_id").references(() => inquiries.id),
    buyerName: text("buyer_name").notNull(),
    buyerPhone: text("buyer_phone"),
    // The reservation fee the agent collected, and the official receipt they issued.
    receiptNo: text("receipt_no").notNull(),
    amount: money("amount").notNull(),
    method: paymentMethod("method").notNull(),
    referenceNo: text("reference_no"),
    notes: text("notes"),
    reportedById: text("reported_by_id").notNull(), // the agent's login
    // The day it counts for: reports after the 9 PM cut-off count for the next day.
    countsOn: date("counts_on", { mode: "string" }).notNull(),
    status: reportStatus("status").notNull().default("PENDING"),
    decidedById: text("decided_by_id"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    rejectReason: text("reject_reason"),
    contractId: text("contract_id").references(() => contracts.id),
    createdAt: createdAt(),
  },
  (t) => [
    index("reservation_reports_status_idx").on(t.status),
    index("reservation_reports_agent_idx").on(t.agentId),
    // One report waiting per lot.
    uniqueIndex("reservation_reports_one_pending_per_lot").on(t.lotId).where(sql`status = 'PENDING'`),
  ],
);

// A file's bytes, kept in the database so backups and restores carry them along.
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

// Proof of a payment: a photo of the deposit slip, a GCash screenshot, a PDF. An agent attaches
// one to a reservation they report; the office to a payment it records. A report's proof moves
// onto the reservation fee payment when the office makes the contract.
export const paymentProofs = pgTable(
  "payment_proofs",
  {
    id: id(),
    reportId: text("report_id").references(() => reservationReports.id),
    paymentId: text("payment_id").references(() => payments.id),
    fileName: text("file_name").notNull(),
    contentType: text("content_type").notNull(), // image/jpeg, image/png, image/webp, application/pdf
    size: integer("size").notNull(), // bytes
    data: bytea("data").notNull(),
    uploadedById: text("uploaded_by_id")
      .notNull()
      .references(() => user.id),
    createdAt: createdAt(),
  },
  (t) => [index("payment_proofs_report_idx").on(t.reportId), index("payment_proofs_payment_idx").on(t.paymentId)],
);

// What the commission percentage is applied to.
export const commissionBasis = pgEnum("commission_basis", [
  "CONTRACT_PRICE", // % of the selling price
  "AMOUNT_COLLECTED", // % of what the buyer has actually paid so far
]);

// When the agent becomes entitled to the commission.
export const commissionTrigger = pgEnum("commission_trigger", [
  "ON_RESERVATION",
  "ON_DOWN_PAYMENT",
  "ON_PERCENT_PAID", // after the buyer has paid triggerPercent of the price
  "ON_FULL_PAYMENT",
]);

// The company's commission policy, set by the owner instead of hard-coded in the app.
export const commissionRules = pgTable("commission_rules", {
  id: id(),
  name: text("name").notNull().unique(), // "Standard"
  rate: percent("rate").notNull(), // the selling agent's share, e.g. 5.00 = 5%
  // The lead agent's override on each sale their team makes, e.g. 3.00 = 3%.
  leadRate: percent("lead_rate"),
  basis: commissionBasis("basis").notNull().default("CONTRACT_PRICE"),
  trigger: commissionTrigger("trigger").notNull().default("ON_DOWN_PAYMENT"),
  triggerPercent: percent("trigger_percent"), // only for ON_PERCENT_PAID
  isDefault: boolean("is_default").notNull().default(false),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// PENDING = sale made, conditions not met yet · ELIGIBLE = earned, ready to pay · PAID
export const commissionStatus = pgEnum("commission_status", ["PENDING", "ELIGIBLE", "PAID", "CANCELLED"]);

// SELLING = the agent who made the sale · LEAD = their lead agent's override on it
export const commissionRole = pgEnum("commission_role", ["SELLING", "LEAD"]);

export const commissions = pgTable(
  "commissions",
  {
    id: id(),
    contractId: text("contract_id")
      .notNull()
      .references(() => contracts.id),
    agentId: text("agent_id")
      .notNull()
      .references(() => agents.id),
    role: commissionRole("role").notNull().default("SELLING"),
    ruleId: text("rule_id").references(() => commissionRules.id),
    // Copied from the rule when the sale is made, so a later policy change
    // doesn't change commissions on deals that already happened.
    rate: percent("rate").notNull(),
    basis: commissionBasis("basis").notNull(),
    amount: money("amount").notNull(),
    status: commissionStatus("status").notNull().default("PENDING"),
    eligibleAt: timestamp("eligible_at", { withTimezone: true }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    paymentReference: text("payment_reference"),
    createdAt: createdAt(),
  },
  // One commission per sale for the selling agent, and one for their lead.
  (t) => [uniqueIndex("commissions_contract_role_unique").on(t.contractId, t.role)],
);

// ─────────────────────────── Calendar ───────────────────────────

// Events people add themselves. Payment due dates, reservation expiries, follow-ups and
// commissions also show on the calendar, but they come from their own tables, not this one.
export const eventKind = pgEnum("event_kind", [
  "SITE_VISIT", // a tripping: showing the lots to a prospect
  "SIGNING", // signing a contract or deed
  "MEETING",
  "OTHER",
]);

export const events = pgTable(
  "events",
  {
    id: id(),
    kind: eventKind("kind").notNull().default("SITE_VISIT"),
    title: text("title").notNull(),
    // A calendar day in Manila, and optional times ("14:30"), so all-day events need no clock.
    day: date("day", { mode: "string" }).notNull(),
    startTime: text("start_time"),
    endTime: text("end_time"),
    place: text("place"),
    notes: text("notes"),
    // Who it's for. An agent sees events assigned to them and events for everyone.
    agentId: text("agent_id").references(() => agents.id),
    forEveryone: boolean("for_everyone").notNull().default(false),
    // Optional links, so the event opens the client or the sale it's about.
    inquiryId: text("inquiry_id").references(() => inquiries.id),
    contractId: text("contract_id").references(() => contracts.id),
    lotId: text("lot_id").references(() => lots.id),
    createdById: text("created_by_id").references(() => user.id),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("events_day_idx").on(t.day), index("events_agent_idx").on(t.agentId)],
);

// ─────────────────────────── Personal settings ───────────────────────────

// Each person's own choices. Which subdivisions they see: a list of plan slugs
// ("costa-preciosa", "consolacion"); empty means all of them.
export const userSettings = pgTable("user_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  subdivisions: text("subdivisions").array().notNull().default(sql`'{}'::text[]`),
  // Parcela's emails to this person: the 7 AM summary, and news about their own reservations.
  emails: boolean("emails").notNull().default(true),
  updatedAt: updatedAt(),
});

// ─────────────────────────── Audit ───────────────────────────

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: id(),
    actorId: text("actor_id"), // user who made the change (linked after auth is added)
    action: text("action").notNull(), // "lot.status_changed", "payment.voided", ...
    entity: text("entity").notNull(), // "lot", "payment", ...
    entityId: text("entity_id").notNull(),
    before: jsonb("before"),
    after: jsonb("after"),
    createdAt: createdAt(),
  },
  (t) => [
    index("audit_logs_entity_idx").on(t.entity, t.entityId),
    index("audit_logs_created_at_idx").on(t.createdAt),
  ],
);

// ─────────────────────────── Relations (for db.query) ───────────────────────────

export const projectsRelations = relations(projects, ({ many }) => ({
  blocks: many(blocks),
  lots: many(lots),
}));

export const blocksRelations = relations(blocks, ({ one, many }) => ({
  project: one(projects, { fields: [blocks.projectId], references: [projects.id] }),
  lots: many(lots),
}));

export const lotsRelations = relations(lots, ({ one, many }) => ({
  project: one(projects, { fields: [lots.projectId], references: [projects.id] }),
  block: one(blocks, { fields: [lots.blockId], references: [blocks.id] }),
  contracts: many(contracts),
  inquiries: many(inquiries),
}));

export const agentsRelations = relations(agents, ({ one, many }) => ({
  user: one(user, { fields: [agents.userId], references: [user.id] }),
  inquiries: many(inquiries),
  contracts: many(contracts),
  commissions: many(commissions),
}));

export const buyersRelations = relations(buyers, ({ many }) => ({
  contracts: many(contracts),
}));

export const inquiriesRelations = relations(inquiries, ({ one }) => ({
  agent: one(agents, { fields: [inquiries.agentId], references: [agents.id] }),
  lot: one(lots, { fields: [inquiries.lotId], references: [lots.id] }),
}));

export const contractsRelations = relations(contracts, ({ one, many }) => ({
  lot: one(lots, { fields: [contracts.lotId], references: [lots.id] }),
  buyer: one(buyers, { fields: [contracts.buyerId], references: [buyers.id] }),
  agent: one(agents, { fields: [contracts.agentId], references: [agents.id] }),
  installments: many(installments),
  payments: many(payments),
  commissions: many(commissions),
}));

export const installmentsRelations = relations(installments, ({ one }) => ({
  contract: one(contracts, { fields: [installments.contractId], references: [contracts.id] }),
}));

export const paymentsRelations = relations(payments, ({ one }) => ({
  contract: one(contracts, { fields: [payments.contractId], references: [contracts.id] }),
}));

export const commissionRulesRelations = relations(commissionRules, ({ many }) => ({
  commissions: many(commissions),
}));

export const commissionsRelations = relations(commissions, ({ one }) => ({
  contract: one(contracts, { fields: [commissions.contractId], references: [contracts.id] }),
  agent: one(agents, { fields: [commissions.agentId], references: [agents.id] }),
  rule: one(commissionRules, { fields: [commissions.ruleId], references: [commissionRules.id] }),
}));