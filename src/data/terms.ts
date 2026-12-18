import type { ContractDefaults } from "../lib/contract-defaults";

// Standard payment terms that pre-fill a new contract. Every contract can change them.
//
// Taken from AAAC's own Contracts to Sell (San Miguel documents, Dec 2026), until an admin
// confirms them: admins change them on the Settings page (saved in the database, per
// subdivision), and every new contract starts from what's saved there. Existing contracts
// keep the terms they were signed with.
//
// What the contracts show:
// - No interest: the monthly payment is the balance divided by the months.
// - No late penalty. There's a 30-day grace period, and missing 3 monthly payments in a
//   row is a default (the contract ends).
//
// From the meeting with AAAC (Dec 2026), which replaces what the older contracts show:
// - A reservation costs ₱20,000 per lot and holds it for 15 days as standard. An admin can set
//   15, 20, 25 or 30 days, never more than 30.
// - The down payment is 20% of the price (the reservation fee counts toward it), paid monthly
//   over 6 months or 1 year, as the buyer chooses. The first one falls due when the hold ends.
// - Once the buyer pays that first down payment, the sale goes ahead: the contract is Paying
//   and the lot is Sold. Missed down payments then count like missed monthly payments.
// - A cash buyer (pays everything at once) gets 5% off the price.
export const MAX_RESERVATION_DAYS = 30;
export const RESERVATION_DAY_CHOICES = [15, 20, 25, 30] as const;
export const DOWN_PAYMENT_MONTH_CHOICES = [6, 12] as const;

// The daily cut-off (meeting with AAAC, Dec 2026): reservations reported from 8 PM on count
// for the next day. The lot is still held the moment it's reported.
export const CUTOFF_HOUR = 20;

// Before a lot is taken back, the buyer gets 3 notices (same meeting): the 1st as soon as the
// reservation lapses or the contract is in default, the 2nd 5 days later, the 3rd 10 days after
// the 1st. AAAC gave no number for the time to pay after the 3rd: 5 days is our assumption, the
// same gap as between the others.
export const DEFAULT_TERMS = {
  reservationFee: 20000, // pesos, per lot
  reservationDays: 15, // how long a reservation holds the lot; the down payment is due then
  downPaymentPercent: 20, // of the price
  reservationInDownPayment: true, // a reservation fee, if any, counts toward the down payment
  downPaymentMonths: 6, // monthly payments; the buyer may take 12. 1 = in one payment
  termMonths: 24, // monthly payments for the balance; 0 = balance in one payment
  cashDiscountPercent: 5, // off the price, for a buyer who pays it all at once
  interestRate: 0, // % per year on the balance
  penaltyRate: 0, // % per month on late amounts
  secondNoticeDays: 5, // days after the 1st forfeiture notice
  thirdNoticeDays: 10, // days after the 1st forfeiture notice
  finalNoticeDays: 5, // days to pay after the 3rd notice, before the lot can be taken back
  // Who pays the closing taxes and fees, as in the Costa Preciosa contracts: the buyer.
  cgtPaidBy: "BUYER",
  dstPaidBy: "BUYER",
  transferTaxPaidBy: "BUYER",
  registrationFeesPaidBy: "BUYER",
} as const;

// Where a subdivision's contracts differ from the above. Keyed by the plan's slug.
export const PROJECT_TERMS: Record<string, Partial<ContractDefaults>> = {
  // Costa Preciosa: the buyer pays every tax and fee.
  "costa-preciosa": {},
  // Consolacion: the seller pays capital gains tax and documentary stamp tax (and the
  // subdivision and notarial charges); the buyer pays transfer tax and registration.
  // Most of these contracts run 12 months.
  consolacion: {
    termMonths: 12,
    cgtPaidBy: "SELLER",
    dstPaidBy: "SELLER",
  },
};

// The standard commission, used when an agent has no rate of their own. From the meeting with
// AAAC (Dec 2026): 5% to the selling agent and 3% to their lead agent, 8% in all. Admins can
// change both on the Commissions page; this is only the starting point.
export const DEFAULT_COMMISSION = {
  name: "Standard",
  rate: 5, // % of the selling price, to the agent who made the sale
  leadRate: 3, // % of the selling price, to the selling agent's lead agent
  trigger: "ON_DOWN_PAYMENT", // earned once the down payment is fully paid
} as const;

// When a buyer may take the lot. Costa Preciosa's Contract to Sell (Possession of Property):
// AAAC hands over the lot "after the necessary site development and after cumulative
// payment of at least sixty percent (60%) of the total contract price". Consolacion's
// contracts promise peaceful possession with no percentage, so they're not listed.
export const POSSESSION_PERCENT: Record<string, number> = {
  "costa-preciosa": 60,
};
