// Payment words shared by the server and the browser.
export const PAYMENT_METHODS = ["CASH", "BANK_TRANSFER", "GCASH", "CHECK", "OTHER"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  CASH: "Cash",
  BANK_TRANSFER: "Bank transfer",
  GCASH: "GCash",
  CHECK: "Check",
  OTHER: "Other",
};

/** Simple late charge so far: rate % a month on the late amount, for each month (or part) it's late. */
export function penaltySoFar(late: number, lateSince: string | null, ratePerMonth: number, today: string): number {
  if (!lateSince || late <= 0 || ratePerMonth <= 0) return 0;
  const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${lateSince}T00:00:00Z`)) / 86_400_000);
  const months = Math.max(1, Math.ceil(days / 30));
  return Math.round((late * ratePerMonth * months) / 100);
}
