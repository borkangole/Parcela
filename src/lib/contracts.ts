// Contract words and the rule that turns payments into "what's paid, what's due".
// Shared by the server and the browser.
import { POSSESSION_PERCENT } from "../data/terms";
import { addDays, formatDay } from "./dates";
import type { ScheduleKind } from "./schedule";

export const CONTRACT_STATUSES = ["RESERVED", "ACTIVE", "COMPLETED", "CANCELLED"] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];

export const CONTRACT_STATUS_LABEL: Record<ContractStatus, string> = {
  RESERVED: "Reserved",
  ACTIVE: "Paying",
  COMPLETED: "Fully paid",
  CANCELLED: "Cancelled",
};

/**
 * How much a buyer must have paid for the sale to go ahead (Reserved → Paying, lot Sold): the
 * reservation fee and the first payment after it, which is the first down payment (or, for a
 * cash buyer, the whole balance). The rest is then paid as scheduled.
 */
export function amountToStart(lines: { kind: ScheduleKind; dueOn: string; amount: number }[]): number {
  const fee = lines.filter((l) => l.kind === "RESERVATION").reduce((s, l) => s + l.amount, 0);
  const rest = lines.filter((l) => l.kind !== "RESERVATION").sort((a, b) => a.dueOn.localeCompare(b.dueOn));
  const first = rest.find((l) => l.kind === "DOWN_PAYMENT") ?? rest[0];
  return fee + (first?.amount ?? 0);
}

/** The status a contract's verified payments put it in (a cancelled one stays cancelled). */
export function statusFromPaid(paid: number, total: number, toStart: number): "RESERVED" | "ACTIVE" | "COMPLETED" {
  return paid >= total && total > 0 ? "COMPLETED" : paid >= toStart && paid > 0 ? "ACTIVE" : "RESERVED";
}

export const TAX_PARTIES = ["SELLER", "BUYER", "SHARED"] as const;
export type TaxParty = (typeof TAX_PARTIES)[number];
export const TAX_PARTY_LABEL: Record<TaxParty, string> = { SELLER: "Seller", BUYER: "Buyer", SHARED: "Shared" };

export const TAXES = [
  ["cgtPaidBy", "Capital gains tax"],
  ["dstPaidBy", "Documentary stamp tax"],
  ["transferTaxPaidBy", "Transfer tax"],
  ["registrationFeesPaidBy", "Registration fees"],
] as const;

export type LineState = "PAID" | "PARTIAL" | "LATE" | "DUE" | "UPCOMING";

export type AllocatedLine = {
  number: number;
  kind: ScheduleKind;
  label: string;
  dueOn: string;
  amount: number; // centavos
  paid: number; // centavos covered by verified payments
  state: LineState;
};

/**
 * Verified payments cover the schedule oldest-first: the reservation fee, then the
 * down payment, then each month. Whatever isn't covered and is past its day is late.
 */
export function allocate(
  lines: Omit<AllocatedLine, "paid" | "state">[],
  paidTotal: number,
  today: string,
): AllocatedLine[] {
  let left = paidTotal;
  return lines.map((l) => {
    const paid = Math.min(left, l.amount);
    left -= paid;
    const state: LineState =
      paid >= l.amount ? "PAID" : l.dueOn < today ? "LATE" : paid > 0 ? "PARTIAL" : l.dueOn === today ? "DUE" : "UPCOMING";
    return { ...l, paid, state };
  });
}

// ─────────────────────────── Missed payments and default ───────────────────────────
// From AAAC's Contracts to Sell: a payment not made on its due day is missed; there's a
// grace period of 30 days counted from the day after the first missed due day; and missing
// 3 monthly payments in a row is a default, after which AAAC may end the contract with a
// Notice of Termination. Parcela only shows this. Ending a contract is always the owner's
// decision, made with Cancel on the contract.

/** Missed payments in a row that make a default. */
export const MISSED_FOR_DEFAULT = 3;
/** Days of grace after the first missed due day. */
export const GRACE_DAYS = 30;

export type Standing = {
  /** GOOD: nothing missed. MISSED: 1. AT_RISK: one short of a default. DEFAULT: in default. */
  level: "GOOD" | "MISSED" | "AT_RISK" | "DEFAULT";
  missed: number; // payments past their due day and not fully paid, in a row
  firstMissedOn: string | null; // due day of the oldest one
  graceUntil: string | null; // the grace period's last day
  defaultSince: string | null; // the day after the due day of the payment that made it a default
};

/**
 * How far behind a paying contract is. Payments cover the schedule oldest-first, so every
 * late line follows the one before it: their count is how many were missed in a row.
 * Only contracts being paid off count; a reservation waiting on its down payment lapses instead.
 */
export function standing(lines: AllocatedLine[], status: ContractStatus): Standing {
  const late = status === "ACTIVE" ? lines.filter((l) => l.state === "LATE") : [];
  const missed = late.length;
  const first = late[0]?.dueOn ?? null;
  return {
    level: missed === 0 ? "GOOD" : missed >= MISSED_FOR_DEFAULT ? "DEFAULT" : missed === MISSED_FOR_DEFAULT - 1 ? "AT_RISK" : "MISSED",
    missed,
    firstMissedOn: first,
    graceUntil: first ? addDays(first, GRACE_DAYS) : null,
    defaultSince: missed >= MISSED_FOR_DEFAULT ? addDays(late[MISSED_FOR_DEFAULT - 1].dueOn, 1) : null,
  };
}

/** One line for lists: "2 missed in a row", "In default". Null when nothing is missed. */
export function standingLabel(s: Standing): string | null {
  if (s.level === "DEFAULT") return "In default";
  if (s.level === "AT_RISK") return `${s.missed} missed in a row`;
  if (s.level === "MISSED") return "1 missed";
  return null;
}

/** A sentence for the contract page and the statement. */
export function describeStanding(s: Standing): string | null {
  if (s.level === "DEFAULT")
    return `${s.missed} payments missed in a row. Under the Contract to Sell, the account has been in default since ${formatDay(s.defaultSince!)}.`;
  if (s.level === "AT_RISK")
    return `${s.missed} payments missed in a row. Under the Contract to Sell, missing ${MISSED_FOR_DEFAULT} in a row puts the contract in default.`;
  if (s.level === "MISSED") return `1 payment missed, due ${formatDay(s.firstMissedOn!)}. The grace period runs until ${formatDay(s.graceUntil!)}.`;
  return null;
}

// ─────────────────────────── Possession ───────────────────────────

export type Possession = {
  percent: number; // of the contract price, e.g. 60
  threshold: number; // centavos that must be paid
  reached: boolean;
  reachedOn: string | null; // the day the payment that crossed it was made, when known
  toGo: number; // centavos still to pay to reach it
};

/**
 * Where a contract stands against its possession clause (POSSESSION_PERCENT), or null when
 * its subdivision's contracts have none. Counts verified payments only. Pass the verified
 * payments to learn the day it was reached; without them, only whether it was.
 */
export function possession(
  slug: string | null | undefined,
  price: number,
  paidTotal: number,
  verified?: { paidOn: string; recordedAt?: string; amount: number }[],
): Possession | null {
  const percent = slug ? POSSESSION_PERCENT[slug] : undefined;
  if (!percent) return null;
  const threshold = Math.ceil((price * percent) / 100);
  const reached = paidTotal >= threshold;
  let reachedOn: string | null = null;
  if (reached && verified) {
    let sum = 0;
    const inOrder = [...verified].sort(
      (a, b) => a.paidOn.localeCompare(b.paidOn) || (a.recordedAt ?? "").localeCompare(b.recordedAt ?? ""),
    );
    for (const p of inOrder) {
      sum += p.amount;
      if (sum >= threshold) {
        reachedOn = p.paidOn;
        break;
      }
    }
  }
  return { percent, threshold, reached, reachedOn, toGo: Math.max(threshold - paidTotal, 0) };
}

/** "₱1,234.56" from centavos. */
export const centsToPesos = (c: number) => c / 100;

/** Names for saved schedule lines, like the preview: "Down payment 2 of 3", "Month 5 of 36". */
export function labelLines<T extends { kind: ScheduleKind }>(
  lines: T[],
  /** Who pays the balance in one go, named on its line. */
  through?: "PAG_IBIG" | "BANK" | "IN_HOUSE" | null,
): (T & { label: string })[] {
  const total: Record<ScheduleKind, number> = { RESERVATION: 0, DOWN_PAYMENT: 0, MONTHLY: 0, BALANCE: 0 };
  for (const l of lines) total[l.kind]++;
  const seen: Record<ScheduleKind, number> = { RESERVATION: 0, DOWN_PAYMENT: 0, MONTHLY: 0, BALANCE: 0 };
  return lines.map((l) => {
    const k = ++seen[l.kind];
    const n = total[l.kind];
    const label =
      l.kind === "RESERVATION"
        ? "Reservation fee"
        : l.kind === "BALANCE"
          ? through === "PAG_IBIG"
            ? "Balance, through Pag-IBIG"
            : through === "BANK"
              ? "Balance, through a bank loan"
              : "Balance"
          : l.kind === "DOWN_PAYMENT"
            ? n === 1
              ? "Down payment"
              : `Down payment ${k} of ${n}`
            : `Month ${k} of ${n}`;
    return { ...l, label };
  });
}
