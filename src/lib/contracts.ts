// Contract words and the rule that turns payments into "what's paid, what's due".
// Shared by the server and the browser.
import type { ScheduleKind } from "./schedule";

export const CONTRACT_STATUSES = ["RESERVED", "ACTIVE", "COMPLETED", "CANCELLED"] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];

export const CONTRACT_STATUS_LABEL: Record<ContractStatus, string> = {
  RESERVED: "Reserved",
  ACTIVE: "Paying",
  COMPLETED: "Fully paid",
  CANCELLED: "Cancelled",
};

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

/** "₱1,234.56" from centavos. */
export const centsToPesos = (c: number) => c / 100;

/** Names for saved schedule lines, like the preview: "Down payment 2 of 3", "Month 5 of 36". */
export function labelLines<T extends { kind: ScheduleKind }>(lines: T[]): (T & { label: string })[] {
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
          ? "Balance"
          : l.kind === "DOWN_PAYMENT"
            ? n === 1
              ? "Down payment"
              : `Down payment ${k} of ${n}`
            : `Month ${k} of ${n}`;
    return { ...l, label };
  });
}
