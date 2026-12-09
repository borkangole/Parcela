// Commission words shared by the server and the browser.

export const COMMISSION_TRIGGERS = ["ON_RESERVATION", "ON_DOWN_PAYMENT", "ON_PERCENT_PAID", "ON_FULL_PAYMENT"] as const;
export type CommissionTrigger = (typeof COMMISSION_TRIGGERS)[number];

/** "Earned when …" */
export const TRIGGER_LABEL: Record<CommissionTrigger, string> = {
  ON_RESERVATION: "the reservation fee is paid",
  ON_DOWN_PAYMENT: "the down payment is fully paid",
  ON_PERCENT_PAID: "the buyer has paid a share of the price",
  ON_FULL_PAYMENT: "the lot is fully paid",
};

export type CommissionStatus = "PENDING" | "ELIGIBLE" | "PAID" | "CANCELLED";

export const COMMISSION_STATUS_LABEL: Record<CommissionStatus, string> = {
  PENDING: "Not earned yet",
  ELIGIBLE: "Ready to pay",
  PAID: "Paid",
  CANCELLED: "Cancelled",
};

export function describeRule(rule: { rate: number; leadRate?: number; trigger: CommissionTrigger; triggerPercent: number | null }) {
  const when =
    rule.trigger === "ON_PERCENT_PAID"
      ? `the buyer has paid ${rule.triggerPercent ?? 0}% of the price`
      : TRIGGER_LABEL[rule.trigger];
  const lead = rule.leadRate ? `, plus ${rule.leadRate}% to their lead agent` : "";
  return `${rule.rate}% of the selling price to the selling agent${lead}, earned when ${when}`;
}

export const COMMISSION_ROLE_LABEL = { SELLING: "Selling", LEAD: "Lead override" } as const;

/**
 * How much the buyer must have paid (centavos, verified) before the commission is earned.
 * Shared by the server, which moves the status, and the page, which shows "₱X to go".
 */
export function amountNeeded(
  rule: { trigger: CommissionTrigger; triggerPercent: number | null },
  sale: { price: number; lines: { kind: string; amount: number }[] },
): number {
  const sum = (kinds: string[]) => sale.lines.filter((l) => kinds.includes(l.kind)).reduce((s, l) => s + l.amount, 0);
  switch (rule.trigger) {
    case "ON_RESERVATION":
      return Math.max(sum(["RESERVATION"]), 1);
    case "ON_DOWN_PAYMENT":
      // A cash buyer has no down payment: the commission waits for the full payment.
      return sum(["DOWN_PAYMENT"]) === 0 && sale.lines.some((l) => l.kind === "BALANCE")
        ? Math.max(sale.lines.reduce((s, l) => s + l.amount, 0), 1)
        : Math.max(sum(["RESERVATION", "DOWN_PAYMENT"]), 1);
    case "ON_PERCENT_PAID":
      return Math.max(Math.round((sale.price * (rule.triggerPercent ?? 0)) / 100), 1);
    case "ON_FULL_PAYMENT":
      return Math.max(sale.lines.reduce((s, l) => s + l.amount, 0), 1);
  }
}
