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
// - The down payment is paid in one go, on signing. 30% is the most common; some are
//   0% or 50%, or a fixed amount.
// - No reservation fee is mentioned in any of them. Confirm with AAAC.
export const DEFAULT_TERMS = {
  reservationFee: 0, // pesos. None in their contracts.
  reservationDays: 7, // time to sign and pay the down payment after a lot is reserved
  downPaymentPercent: 30, // of the price
  reservationInDownPayment: true, // a reservation fee, if any, counts toward the down payment
  downPaymentMonths: 1, // 1 = in one payment, on signing
  termMonths: 24, // monthly payments for the balance; 0 = balance in one payment
  interestRate: 0, // % per year on the balance
  penaltyRate: 0, // % per month on late amounts
  // Who pays the closing taxes and fees, as in the Costa Preciosa contracts: the buyer.
  cgtPaidBy: "BUYER",
  dstPaidBy: "BUYER",
  transferTaxPaidBy: "BUYER",
  registrationFeesPaidBy: "BUYER",
} as const;

// Where a subdivision's contracts differ from the above. Keyed by the plan's slug.
export const PROJECT_TERMS: Record<string, Partial<ContractDefaults>> = {
  // Costa Preciosa: 30% down, 12 or 24 months; the buyer pays every tax and fee.
  "costa-preciosa": {},
  // Consolacion: the seller pays capital gains tax and documentary stamp tax (and the
  // subdivision and notarial charges); the buyer pays transfer tax and registration.
  // 30% down; most of these contracts run 12 months.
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
