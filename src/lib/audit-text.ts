// Every history entry, in words. Shared by each record's own History panel and the
// History page, so a change reads the same wherever it shows up.
// Plain functions, no "use client": the server and the browser both call them.
import { BALANCE_THROUGH_LABEL, type BalanceThrough } from "../data/terms";
import { EVENT_KIND_LABEL, type EventKind } from "./calendar";
import { NOTICE_DELIVERY_LABEL, type NoticeDelivery, type NoticeNumber, ORDINAL } from "./notices";
import { COMMISSION_STATUS_LABEL, type CommissionStatus, TRIGGER_LABEL, type CommissionTrigger } from "./commissions";
import { TAX_PARTY_LABEL, TAXES, type TaxParty } from "./contracts";
import { formatDay } from "./dates";
import { formatPesoExact, formatPrice } from "./format";
import { INQUIRY_SOURCE_LABEL, INQUIRY_STATUS_LABEL, type InquiryStatus } from "./inquiries";

/** What a describer needs from an entry. */
export type AuditEntry = {
  action: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
};

const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const peso = (v: unknown) => formatPesoExact(Number(v));
const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

// ─────────────────────────── Contracts and payments ───────────────────────────

// An edit to a contract, field by field: "Agent: Ana → Ben · Price: ₱1,000,000.00 → ₱950,000.00".
const CONTRACT_FIELD: Record<string, [string, (v: unknown) => string]> = {
  agent: ["Agent", s],
  reservationExpiresAt: ["Reservation until", (v) => (v ? formatDay(s(v)) : "none")],
  totalPrice: ["Price", peso],
  reservationFee: ["Reservation fee", peso],
  reservationInDownPayment: ["Fee counts toward the down payment", (v) => (v ? "yes" : "no")],
  downPayment: ["Down payment", peso],
  downPaymentMonths: ["Down payment months", s],
  downPaymentInterestRate: ["Down payment interest", (v) => `${Number(v)}% a month`],
  termMonths: ["In-house months", s],
  balanceThrough: ["Balance through", (v) => (v ? (BALANCE_THROUGH_LABEL[v as BalanceThrough] ?? s(v)) : "none")],
  interestRate: ["Interest", (v) => `${Number(v)}% a year`],
  penaltyRate: ["Late penalty", (v) => `${Number(v)}% a month`],
  monthlyAmortization: ["Monthly", peso],
  reservedAt: ["Reserved on", (v) => formatDay(s(v))],
  startDate: ["Balance starts", (v) => formatDay(s(v))],
};

function describeContractEdit(e: AuditEntry): string {
  const before = e.before ?? {};
  const after = e.after ?? {};
  const parts = Object.keys(after).map((k) => {
    const [label, show] = CONTRACT_FIELD[k] ?? [k, s];
    return `${label}: ${show(before[k])} → ${show(after[k])}`;
  });
  return parts.length ? `Edited. ${parts.join(" · ")}` : "Edited";
}

export function describeContractEvent(e: AuditEntry): string {
  const after = e.after ?? {};
  switch (e.action) {
    case "contract.created":
      return `Reserved Lot ${s(after.lot)} at ${peso(after.price)} (${peso(after.total)} in all)${
        after.buyers ? `, ${s(after.buyers)} buyers` : ""
      }${after.balanceThrough ? `, balance ${BALANCE_THROUGH_LABEL[after.balanceThrough as BalanceThrough] ?? s(after.balanceThrough)}` : ""}`;
    case "contract.extended":
      return `Reservation extended to ${formatDay(s(after.until))}`;
    case "contract.cancelled":
      return `Cancelled${after.buyerAsked ? " at the buyer's request" : ""}: ${s(after.reason)}${
        after.refund ? ` · refund ${peso(after.refund)}` : ""
      }`;
    case "contract.notice_sent":
      return `${ORDINAL[after.number as NoticeNumber]} notice sent, ${
        NOTICE_DELIVERY_LABEL[after.delivery as NoticeDelivery]?.toLowerCase() ?? s(after.delivery)
      }: ${peso(after.amount)} to pay before ${formatDay(s(after.nextOn))}`;
    case "contract.notice_withdrawn":
      return `${ORDINAL[(e.before ?? {}).number as NoticeNumber]} notice withdrawn: ${s(after.reason)}`;
    case "contract.forfeited":
      return `Forfeited after 3 notices. ${Number(after.kept) > 0 ? `${peso(after.kept)} kept` : "Nothing had been paid"}`;
    case "contract.taxes_changed":
      return TAXES.filter(([k]) => (e.before ?? {})[k] !== after[k])
        .map(([k, label]) => `${label}: ${TAX_PARTY_LABEL[after[k] as TaxParty] ?? s(after[k])}`)
        .join(" · ");
    case "contract.status_changed":
      return after.status === "ACTIVE"
        ? "Down payment started: now paying, lot sold"
        : after.status === "COMPLETED"
          ? "Fully paid"
          : "Back to reserved: the first down payment is no longer covered";
    case "contract.buyer_added":
      return `${s(after.name)} added as a buyer`;
    case "contract.buyer_removed":
      return `${s((e.before ?? {}).name)} taken off as a buyer`;
    case "contract.edited":
      return describeContractEdit(e);
    case "contract.deleted":
      return `Deleted ${s((e.before ?? {}).contractNo)}${(e.before ?? {}).lot ? ` (Lot ${s((e.before ?? {}).lot)})` : ""}: made by mistake`;
    case "payment.recorded":
      return `Payment recorded: ${peso(after.amount)}, receipt ${s(after.receiptNo)}`;
    case "payment.recorded_verified":
      return `Payment recorded and verified: ${peso(after.amount)}, receipt ${s(after.receiptNo)}`;
    case "payment.verified":
      return `Payment verified: ${peso(after.amount)}, receipt ${s(after.receiptNo)}`;
    case "payment.voided":
      return `Payment voided: receipt ${s(after.receiptNo)} (${s(after.reason)})`;
    default:
      return e.action;
  }
}

// ─────────────────────────── Lots ───────────────────────────

export function describeLotEvent(e: AuditEntry): string {
  const after = e.after ?? {};
  if (e.action === "lot.put_on_hold") return `Put on hold: ${s(after.reason ?? after.notes)}`;
  if (e.action === "lot.released") return after.reason ? `Back on sale: ${s(after.reason)}` : "Released for sale";
  if (e.action === "lot.held_for_report") return `Held for ${s(after.buyer)}, reported by ${s(after.agent)}`;
  if (e.action === "lot.reserved") return `Reserved under ${s(after.contract) || "a contract"}`;
  if (e.action === "lot.contract_deleted") return `Back on sale: ${s(after.contract)} was deleted`;
  if (e.action === "lot.sold") return `Sold: the down payment on ${s(after.contract) || "its contract"} has started`;
  if (e.action === "lot.unsold") return `Back to reserved: a payment on ${s(after.contract) || "its contract"} was voided`;
  if (e.action === "lot.contract_cancelled") {
    return `${s(after.contract) || "Contract"} ${after.forfeited ? "forfeited" : "cancelled"}; back on sale`;
  }
  if (e.action !== "lot.updated") return e.action;

  const parts: string[] = [];
  if ("pricePerSqm" in after || "totalPrice" in after) {
    parts.push(
      after.totalPrice
        ? `Price set to ${formatPrice(s(after.totalPrice))} (${formatPrice(s(after.pricePerSqm))} per sq.m.)`
        : "Price cleared",
    );
  }
  if ("titleNo" in after) parts.push(after.titleNo ? `Title no. set to ${s(after.titleNo)}` : "Title no. cleared");
  if ("taxDeclarationNo" in after)
    parts.push(after.taxDeclarationNo ? `Tax declaration no. set to ${s(after.taxDeclarationNo)}` : "Tax declaration no. cleared");
  if ("notes" in after) parts.push(after.notes ? "Notes changed" : "Notes cleared");
  return parts.join(" · ") || "Details changed";
}

// ─────────────────────────── Inquiries ───────────────────────────

const INQUIRY_FIELD: Record<string, string> = {
  clientName: "Name",
  phone: "Phone",
  lot: "Lot",
  source: "Source",
  followUpOn: "Follow-up",
  status: "Status",
  agent: "Agent",
};

export function describeInquiryEvent(e: AuditEntry): string {
  const after = e.after ?? {};
  if (e.action === "inquiry.created") return `Added${after.lot ? ` for Lot ${s(after.lot)}` : ""}${after.note ? `: “${s(after.note)}”` : ""}`;
  if (e.action === "inquiry.noted") return `“${s(after.note)}”`;
  if (e.action === "inquiry.deleted") return `Deleted ${s((e.before ?? {}).clientName)}'s inquiry`;
  if (e.action !== "inquiry.updated") return e.action;
  return Object.entries(after)
    .map(([k, v]) => {
      const label = INQUIRY_FIELD[k] ?? k;
      if (v === null || v === "") return `${label} cleared`;
      if (k === "status") return `Marked ${INQUIRY_STATUS_LABEL[v as InquiryStatus]?.toLowerCase() ?? s(v)}`;
      if (k === "followUpOn") return `Follow-up set for ${formatDay(s(v))}`;
      if (k === "source") return `Source: ${INQUIRY_SOURCE_LABEL[v as keyof typeof INQUIRY_SOURCE_LABEL] ?? s(v)}`;
      if (k === "agent") return `Moved to ${s(v)}`;
      if (k === "lot") return `Lot changed to ${s(v)}`;
      return `${label} changed`;
    })
    .join(" · ");
}

// ─────────────────────────── People ───────────────────────────

const AGENT_FIELD: Record<string, string> = {
  fullName: "name",
  phone: "phone",
  email: "email",
  commissionRate: "commission rate",
};

export function describeAgentEvent(e: AuditEntry): string {
  const after = e.after ?? {};
  switch (e.action) {
    case "agent.created": {
      const what = after.role === "LEAD" ? "Added as a lead agent" : after.lead ? `Added to ${s(after.lead)}'s team` : "Added";
      const where = Array.isArray(after.subdivisions) ? `, in ${(after.subdivisions as string[]).join(" and ")}` : "";
      return `${what}${where}${after.login ? ", with a login" : ""}`;
    }
    case "agent.login_created":
      return `Login created for ${s(after.email)}`;
    case "agent.deactivated":
      return "Deactivated";
    case "agent.reactivated":
      return "Reactivated";
    case "agent.deleted":
      return `Deleted ${s((e.before ?? {}).fullName)}${(e.before ?? {}).hadLogin ? ", with their login" : ""}`;
    case "agent.updated":
      return capital(
        Object.keys(after)
          .map((k) => {
            if (k === "commissionRate") return after[k] ? `commission rate set to ${Number(after[k])}%` : "commission rate set to default";
            if (k === "role") return after[k] === "LEAD" ? "made a lead agent" : "made a selling agent";
            if (k === "lead") return after[k] ? `now on ${s(after[k])}'s team` : "no longer on a team";
            if (k === "subdivisions") return `works in ${(after[k] as string[]).join(" and ")}`;
            return after[k] ? `${AGENT_FIELD[k] ?? k} changed` : `${AGENT_FIELD[k] ?? k} removed`;
          })
          .join(", "),
      );
    default:
      return e.action;
  }
}

export function describeUserEvent(e: AuditEntry): string {
  switch (e.action) {
    case "user.created":
      return "Account created";
    case "user.password_reset":
      return "Password reset";
    case "user.password_changed":
      return e.after?.signedOutOtherDevices ? "Changed their password and signed out other devices" : "Changed their password";
    case "user.signed_out":
      return "Signed out everywhere";
    case "user.deactivated":
      return "Deactivated";
    case "user.reactivated":
      return "Reactivated";
    default:
      return e.action;
  }
}

const BUYER_FIELD: Record<string, string> = { fullName: "Name", phone: "Phone", email: "Email", address: "Address", notes: "Notes" };

export function describeBuyerEvent(e: AuditEntry): string {
  if (e.action === "buyer.created") return "Added from the records before Parcela";
  if (e.action === "buyer.deleted") return `Deleted ${s((e.before ?? {}).fullName)}`;
  if (e.action !== "buyer.updated") return e.action;
  const after = e.after ?? {};
  return Object.keys(after)
    .map((k) => `${BUYER_FIELD[k] ?? k} ${after[k] ? "changed" : "removed"}`)
    .join(" · ");
}

// ─────────────────────────── Commissions ───────────────────────────

export function describeCommissionEvent(e: AuditEntry): string {
  const after = e.after ?? {};
  const before = e.before ?? {};
  switch (e.action) {
    case "commission.created":
      return `${after.role === "LEAD" ? "Lead agent's override" : "Commission"} set up: ${s(after.rate)}%, ${peso(after.amount)}`;
    case "commission.status_changed":
      return `${COMMISSION_STATUS_LABEL[before.status as CommissionStatus] ?? s(before.status)} → ${
        COMMISSION_STATUS_LABEL[after.status as CommissionStatus] ?? s(after.status)
      }`;
    case "commission.paid":
      return `Paid out ${peso(after.amount)} on ${formatDay(s(after.paidOn))}${after.reference ? `, ref. ${s(after.reference)}` : ""}`;
    case "commission.payout_undone":
      return `Payout undone: ${s(after.reason)}`;
    case "commission_rule.updated": {
      const parts: string[] = [];
      if (before.rate !== after.rate) parts.push(`selling rate ${s(before.rate)}% → ${s(after.rate)}%`);
      if ("leadRate" in after && before.leadRate !== after.leadRate) {
        parts.push(`lead agent rate ${s(before.leadRate ?? "none")}% → ${s(after.leadRate)}%`);
      }
      if (before.trigger !== after.trigger || before.triggerPercent !== after.triggerPercent) {
        const when =
          after.trigger === "ON_PERCENT_PAID"
            ? `the buyer has paid ${s(after.triggerPercent)}% of the price`
            : (TRIGGER_LABEL[after.trigger as CommissionTrigger] ?? s(after.trigger));
        parts.push(`earned when ${when}`);
      }
      return `Commission rule: ${parts.join(", ") || "saved"}`;
    }
    default:
      return e.action;
  }
}

// ─────────────────────────── Calendar ───────────────────────────

const EVENT_FIELD: Record<string, string> = {
  kind: "type",
  title: "title",
  day: "day",
  startTime: "time",
  endTime: "end time",
  place: "place",
  notes: "notes",
  agentId: "agent",
  forEveryone: "who it's for",
  inquiryId: "client",
  lotId: "lot",
};

export function describeCalendarEvent(e: AuditEntry): string {
  const after = e.after ?? {};
  const before = e.before ?? {};
  switch (e.action) {
    case "event.created":
      return `${EVENT_KIND_LABEL[after.kind as EventKind] ?? "Event"} added for ${formatDay(s(after.day))}`;
    case "event.cancelled":
      return `Cancelled${before.day ? ` (was ${formatDay(s(before.day))})` : ""}`;
    case "event.updated": {
      if ("day" in after) return `Moved to ${formatDay(s(after.day))}`;
      const fields = [...new Set(Object.keys(after).map((k) => EVENT_FIELD[k] ?? k))];
      return capital(`${fields.join(", ")} changed`);
    }
    default:
      return e.action;
  }
}

// ─────────────────────────── Settings ───────────────────────────

const TERM_LABEL: Record<string, string> = {
  reservationFee: "Reservation fee",
  reservationDays: "Days a reservation holds",
  downPaymentPercent: "Down payment",
  downPaymentMonths: "Down payment months",
  dpInterestRate: "Down payment interest",
  dpInterestFreeMonths: "No down payment interest up to",
  balanceThrough: "Balance paid through",
  termMonths: "In-house term",
  cashDiscountPercent: "Cash discount",
  interestRate: "Interest rate",
  penaltyRate: "Late penalty",
  secondNoticeDays: "2nd notice",
  thirdNoticeDays: "3rd notice",
  finalNoticeDays: "Time to pay after the 3rd notice",
  cgtPaidBy: "Capital gains tax",
  dstPaidBy: "Documentary stamp tax",
  transferTaxPaidBy: "Transfer tax",
  registrationFeesPaidBy: "Registration fees",
};

function term(k: string, v: unknown): string {
  if (k.endsWith("PaidBy")) return TAX_PARTY_LABEL[v as TaxParty] ?? s(v);
  if (k === "balanceThrough") return BALANCE_THROUGH_LABEL[v as BalanceThrough] ?? s(v);
  if (k === "reservationFee") return peso(v);
  if (k === "dpInterestRate" || k === "penaltyRate") return `${s(v)}% a month`;
  if (k.endsWith("Percent") || k.endsWith("Rate")) return `${s(v)}%`;
  if (k.endsWith("Months")) return `${s(v)} months`;
  if (k === "secondNoticeDays" || k === "thirdNoticeDays") return `${s(v)} days after the 1st`;
  if (k === "reservationDays" || k === "finalNoticeDays") return `${s(v)} days`;
  return s(v);
}

export function describeProjectEvent(e: AuditEntry): string {
  const after = e.after ?? {};
  switch (e.action) {
    case "settings.contract_terms_updated":
      if (after.confirmed) return "Standard contract terms confirmed";
      return `Standard terms: ${Object.keys(after)
        .map((k) =>
          k === "reservationInDownPayment"
            ? after[k]
              ? "reservation fee counts toward the down payment"
              : "reservation fee no longer counts toward the down payment"
            : `${TERM_LABEL[k] ?? k}: ${term(k, after[k])}`,
        )
        .join(" · ")}`;
    case "project.agents_report":
      return after.on ? "Agents can report reservations" : "Agents bring leads only: the office reserves";
    case "project.opened_to_agents":
      return after.open ? "Opened to agents" : "Closed to agents: the office only";
    case "project.updated": {
      const before = e.before ?? {};
      const words = { name: "name", location: "location", notes: "notes", ownerName: "owner's name" } as const;
      const changed = (Object.keys(words) as (keyof typeof words)[])
        .filter((k) => k in after && (before[k] ?? null) !== (after[k] ?? null))
        .map((k) => words[k]);
      return changed.length ? `Subdivision ${changed.join(", ")} changed` : "Subdivision details saved";
    }
    default:
      return e.action;
  }
}

// ─────────────────────────── Reported reservations ───────────────────────────

export function describeReportEvent(e: AuditEntry): string {
  const after = e.after ?? {};
  if (e.action === "reservation.reported") {
    return `Reported Lot ${s(after.lot)} for ${s(after.buyer)}: ${peso(after.amount)}, receipt ${s(after.receiptNo)}${
      after.countsOn ? ` (counts for ${formatDay(s(after.countsOn))})` : ""
    }`;
  }
  if (e.action === "reservation.confirmed") return `Confirmed: Lot ${s(after.lot)} is now ${s(after.contract)}`;
  if (e.action === "reservation.rejected") return `Rejected Lot ${s(after.lot)}: ${s(after.reason)}`;
  return e.action;
}

// ─────────────────────────── Everything ───────────────────────────

/** Any entry, from any record. On the History page a note is labelled as one. */
export function describeAuditEvent(e: AuditEntry & { entity: string }): string {
  if (e.action.startsWith("payment.") || e.action.startsWith("contract.")) return describeContractEvent(e);
  if (e.action === "inquiry.noted") return `Note: ${describeInquiryEvent(e)}`;
  switch (e.entity) {
    case "lot":
      return describeLotEvent(e);
    case "inquiry":
      return describeInquiryEvent(e);
    case "agent":
      return describeAgentEvent(e);
    case "user":
      return describeUserEvent(e);
    case "buyer":
      return describeBuyerEvent(e);
    case "commission":
    case "commission_rule":
      return describeCommissionEvent(e);
    case "event":
      return describeCalendarEvent(e);
    case "project":
      return describeProjectEvent(e);
    case "reservation_report":
      return describeReportEvent(e);
    default:
      return e.action;
  }
}
