// The standard terms a new contract starts from. Shared by the Settings page (to edit them),
// the server (to check and save them) and the contract form (to pre-fill it).
import { z } from "zod";
import { BALANCE_THROUGH, DEFAULT_TERMS, MAX_RESERVATION_DAYS, PROJECT_TERMS } from "../data/terms";

const party = z.enum(["SELLER", "BUYER", "SHARED"]);
const num = (label: string, min: number, max: number, whole = false) =>
  z.coerce
    .number({ message: `Enter the ${label}.` })
    .refine((n) => Number.isFinite(n), `Enter the ${label}.`)
    .refine((n) => !whole || Number.isInteger(n), `The ${label} must be a whole number.`)
    .refine((n) => n >= min && n <= max, `The ${label} must be from ${min} to ${max}.`);

export const ContractDefaultsSchema = z
  .object({
    reservationFee: num("reservation fee", 0, 10_000_000),
    reservationDays: num("days a reservation holds", 1, MAX_RESERVATION_DAYS, true),
    downPaymentPercent: num("down payment", 0, 100),
    reservationInDownPayment: z.boolean(),
    downPaymentMonths: num("down payment months", 1, 36, true),
    dpInterestRate: num("down payment interest", 0, 5),
    dpInterestFreeMonths: num("months with no down payment interest", 0, 36, true),
    balanceThrough: z.enum(BALANCE_THROUGH),
    termMonths: num("term", 0, 240, true),
    cashDiscountPercent: num("cash discount", 0, 50),
    interestRate: num("interest rate", 0, 36),
    penaltyRate: num("late penalty", 0, 10),
    secondNoticeDays: num("days to the 2nd notice", 1, 90, true),
    thirdNoticeDays: num("days to the 3rd notice", 2, 180, true),
    finalNoticeDays: num("days to pay after the 3rd notice", 1, 90, true),
    cgtPaidBy: party,
    dstPaidBy: party,
    transferTaxPaidBy: party,
    registrationFeesPaidBy: party,
  })
  .strict()
  .refine((d) => d.thirdNoticeDays > d.secondNoticeDays, { message: "The 3rd notice must come after the 2nd." });

export type ContractDefaults = z.infer<typeof ContractDefaultsSchema>;

/**
 * What's saved, filled in for anything missing from the subdivision's own starting terms
 * (taken from its contracts), then the general ones.
 */
export function withDefaults(saved: Partial<ContractDefaults> | null | undefined, slug?: string | null): ContractDefaults {
  const terms = { ...DEFAULT_TERMS, ...((slug && PROJECT_TERMS[slug]) || {}), ...(saved ?? {}) };
  // Saved before the 30-day limit? A reservation can't hold a lot longer than that now.
  return { ...terms, reservationDays: Math.min(terms.reservationDays, MAX_RESERVATION_DAYS) };
}
