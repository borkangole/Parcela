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
// From the 2nd meeting with AAAC (Dec 2026, in the app), which replaces the 1st one:
// - A reservation costs ₱10,000 per lot and holds it for 30 days as standard. An admin can set
//   10, 15, 25 or 30 days, never more than 30.
// - The down payment is 30% of the price (the reservation fee counts toward it), paid monthly
//   over 6, 12, 18 or 24 months, as the buyer chooses; 24 is the usual. The first one falls due
//   when the hold ends.
// - The 70% balance is paid after the down payment months, through Pag-IBIG, a bank loan, or
//   in-house (to AAAC directly). The months of down payment give the buyer time to get the
//   Pag-IBIG or bank loan approved.
// - Once the buyer pays that first down payment, the sale goes ahead: the contract is Paying
//   and the lot is Sold. Missed down payments then count like missed monthly payments.
// - A cash buyer (pays everything at once) gets 5% off the price.
// - A late payment pays a penalty: 1.5% was suggested (we take it per month on the late amount).
export const MAX_RESERVATION_DAYS = 30;
export const RESERVATION_DAY_CHOICES = [10, 15, 25, 30] as const;
export const DOWN_PAYMENT_MONTH_CHOICES = [12, 16, 18, 24] as const; // AAA Realty's price list (Consolacion)
// Months for an in-house balance, from the same price list.
export const IN_HOUSE_MONTH_CHOICES = [36, 48, 60, 72] as const;

/** "6 months", "1 year", "18 months", "2 years". */
export const monthsLabel = (n: number) => (n % 12 === 0 ? (n === 12 ? "1 year" : `${n / 12} years`) : `${n} months`);

// How the balance after the down payment is paid. Pag-IBIG and a bank pay it in one go once the
// buyer's loan is approved; in-house, the buyer pays AAAC, monthly or in one payment.
export const BALANCE_THROUGH = ["PAG_IBIG", "BANK", "IN_HOUSE"] as const;
export type BalanceThrough = (typeof BALANCE_THROUGH)[number];
export const BALANCE_THROUGH_LABEL: Record<BalanceThrough, string> = {
  PAG_IBIG: "Pag-IBIG",
  BANK: "Bank loan",
  IN_HOUSE: "In-house",
};

// The daily cut-off (2nd meeting with AAAC, Dec 2026): reservations reported from 9 PM on
// count for the next day. The lot is still held the moment it's reported.
export const CUTOFF_HOUR = 21;
export const CUTOFF_LABEL = "9 PM";

// Before a lot is taken back, the buyer gets 3 notices (1st meeting): the 1st as soon as the
// reservation lapses or the contract is in default, the 2nd 5 days later, the 3rd 10 days after
// the 1st. AAAC gave no number for the time to pay after the 3rd: 5 days is our assumption, the
// same gap as between the others.
export const DEFAULT_TERMS = {
  reservationFee: 10000, // pesos, per lot
  reservationDays: 30, // how long a reservation holds the lot; the down payment is due then
  downPaymentPercent: 30, // of the price
  reservationInDownPayment: true, // a reservation fee, if any, counts toward the down payment
  downPaymentMonths: 24, // monthly payments; the buyer may take 12, 16 or 18. 1 = in one payment
  // Interest on the down payment, % per month on what's left, for a down payment spread over more
  // than dpInterestFreeMonths months (equal monthly payments, like a loan). 0 = none.
  dpInterestRate: 0,
  dpInterestFreeMonths: 12,
  balanceThrough: "PAG_IBIG" as BalanceThrough, // how the balance is paid, after the down payment
  termMonths: 24, // in-house only: monthly payments for the balance; 0 = balance in one payment
  cashDiscountPercent: 5, // off the price, for a buyer who pays it all at once
  interestRate: 0, // % per year on the balance
  penaltyRate: 1.5, // % per month on late amounts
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
  // Consolacion: AAAC's price list and financing model (Consolacion Subdivision 95 Lot Price List
  // v2, Dec 2026), followed exactly: a ₱15,000 reservation that holds 30 days (the time to hand in
  // the documents); 30% down, over 12 months with no interest or over 16, 18 or 24 months at 1% a
  // month (equal payments on the down payment less the reservation); the 70% balance after the
  // full down payment, by bank, Pag-IBIG or in-house at 14% a year over 3 to 6 years; 1.5% a month
  // on late payments.
  // The seller pays capital gains tax and documentary stamp tax (and the subdivision and notarial
  // charges); the buyer pays transfer tax and registration.
  consolacion: {
    reservationFee: 15000,
    reservationDays: 30,
    downPaymentPercent: 30,
    downPaymentMonths: 24,
    dpInterestRate: 1,
    dpInterestFreeMonths: 12,
    termMonths: 36,
    interestRate: 14,
    penaltyRate: 1.5,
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
