// Standard payment terms that pre-fill a new contract. Every contract can change them.
//
// PLACEHOLDERS until AAAC confirms their real terms. Change the numbers here and every new
// contract starts from them; existing contracts keep the terms they were signed with.
export const DEFAULT_TERMS = {
  reservationFee: 20000, // pesos
  reservationDays: 30, // how long a reservation holds before it needs the down payment
  downPaymentPercent: 20, // of the price, including the reservation fee
  downPaymentMonths: 1, // 1 = in one payment
  termMonths: 36, // monthly payments for the balance; 0 = balance in one payment
  interestRate: 0, // % per year on the balance
  penaltyRate: 0, // % per month on late amounts (applied in Step 8)
  // Who pays the closing taxes and fees. Common practice in the Philippines.
  cgtPaidBy: "SELLER",
  dstPaidBy: "BUYER",
  transferTaxPaidBy: "BUYER",
  registrationFeesPaidBy: "BUYER",
} as const;

// The standard commission, used when an agent has no rate of their own. PLACEHOLDER until
// AAAC confirms. Admins can change it on the Commissions page; this is only the starting point.
export const DEFAULT_COMMISSION = {
  name: "Standard",
  rate: 5, // % of the selling price
  trigger: "ON_DOWN_PAYMENT", // earned once the down payment is fully paid
} as const;
