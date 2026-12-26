// The payment schedule of a contract: every amount the buyer owes and when.
//
// Pure maths, shared by the contract form (live preview) and the server (which saves it),
// so what an admin sees before saving is exactly what gets saved. Money is in whole
// centavos (integers), so nothing is lost to rounding: the amounts always add up exactly.
import { addDays } from "./dates";

export type ScheduleKind = "RESERVATION" | "DOWN_PAYMENT" | "MONTHLY" | "BALANCE";
export type ScheduleLine = { number: number; kind: ScheduleKind; label: string; dueOn: string; amount: number };

export type Terms = {
  price: number; // centavos
  reservationFee: number; // centavos
  reservationInDownPayment: boolean;
  downPayment: number; // centavos, the full down payment (including the reservation fee if it counts)
  downPaymentMonths: number; // ≥ 1
  termMonths: number; // 0 = balance in one payment
  interestRate: number; // % per year on the balance
  /** % per month on the down payment still owed (equal monthly payments). 0 or absent = none. */
  downPaymentInterestRate?: number;
  reservedOn: string; // YYYY-MM-DD
  downPaymentFirstDue: string; // YYYY-MM-DD
  balanceFirstDue: string; // YYYY-MM-DD
  /** Who pays the balance in one go: named on its line. Monthly balances are in-house. */
  balanceThrough?: "PAG_IBIG" | "BANK" | "IN_HOUSE" | null;
};

const BALANCE_LINE: Record<"PAG_IBIG" | "BANK" | "IN_HOUSE", string> = {
  PAG_IBIG: "Balance, through Pag-IBIG",
  BANK: "Balance, through a bank loan",
  IN_HOUSE: "Balance",
};

export type Schedule = {
  lines: ScheduleLine[];
  financed: number; // the balance after the down payment
  interest: number; // total interest: on the down payment and on the balance
  dpInterest: number; // the part of it on the down payment
  dpMonthly: number; // the usual monthly down payment (0 if in one payment)
  total: number; // everything the buyer pays
  monthly: number; // the usual monthly payment (0 if none)
};

/** Same day of the month, n months later; the 31st becomes the 30th or 28th when needed. */
export function addMonths(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, lastDay));
  return first.toISOString().slice(0, 10);
}

/** Split an amount into n parts that add up exactly; the last part takes the leftover centavos. */
function split(amount: number, n: number): number[] {
  const part = Math.floor(amount / n);
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? amount - part * (n - 1) : part));
}

/** Why these terms can't be used, or null if they're fine. */
export function checkTerms(t: Terms): string | null {
  if (t.price <= 0) return "Enter the price.";
  if (t.reservationFee < 0 || t.downPayment < 0) return "Amounts can't be negative.";
  if (t.reservationInDownPayment && t.downPayment < t.reservationFee) {
    return "The down payment includes the reservation fee, so it can't be smaller than the fee.";
  }
  const paidBeforeBalance = t.reservationInDownPayment ? t.downPayment : t.downPayment + t.reservationFee;
  if (paidBeforeBalance > t.price) return "The reservation fee and down payment are more than the price.";
  if (t.downPaymentMonths < 1 || t.downPaymentMonths > 36) return "Spread the down payment over 1 to 36 months.";
  if (t.termMonths < 0 || t.termMonths > 240) return "The term can be up to 240 months (20 years).";
  if (t.interestRate < 0 || t.interestRate > 36) return "Interest can be 0 to 36% a year.";
  const dpRate = t.downPaymentInterestRate ?? 0;
  if (!Number.isFinite(dpRate) || dpRate < 0 || dpRate > 5) return "Down payment interest can be 0 to 5% a month.";
  if (t.balanceThrough && t.balanceThrough !== "IN_HOUSE" && t.termMonths !== 0) {
    return "A Pag-IBIG or bank loan pays the balance in one go. Monthly payments are for in-house.";
  }
  if (t.downPaymentFirstDue < t.reservedOn) return "The down payment can't be due before the reservation.";
  if (t.balanceFirstDue < t.reservedOn) return "The balance can't be due before the reservation.";
  return null;
}

export function buildSchedule(t: Terms): Schedule {
  const lines: Omit<ScheduleLine, "number">[] = [];

  if (t.reservationFee > 0) {
    lines.push({ kind: "RESERVATION", label: "Reservation fee", dueOn: t.reservedOn, amount: t.reservationFee });
  }

  const dpDue = t.reservationInDownPayment ? t.downPayment - t.reservationFee : t.downPayment;
  let dpInterest = 0;
  let dpMonthly = 0;
  if (dpDue > 0) {
    const n = t.downPaymentMonths;
    const r = (t.downPaymentInterestRate ?? 0) / 100;
    const label = (k: number) => (n === 1 ? "Down payment" : `Down payment ${k + 1} of ${n}`);
    if (r > 0 && n > 1) {
      // Equal monthly payments with interest on what's still owed, like Excel's PMT; the last one
      // clears what's left, so the centavos add up.
      dpMonthly = Math.round((dpDue * r) / (1 - (1 + r) ** -n));
      let owed = dpDue;
      for (let k = 0; k < n; k++) {
        const due = Math.round(owed * r);
        const amount = k === n - 1 ? owed + due : dpMonthly;
        owed -= amount - due;
        dpInterest += due;
        lines.push({ kind: "DOWN_PAYMENT", label: label(k), dueOn: addMonths(t.downPaymentFirstDue, k), amount });
      }
    } else {
      const parts = split(dpDue, n);
      dpMonthly = n > 1 ? parts[0] : 0;
      parts.forEach((amount, k) =>
        lines.push({ kind: "DOWN_PAYMENT", label: label(k), dueOn: addMonths(t.downPaymentFirstDue, k), amount }),
      );
    }
  }

  const financed = t.price - t.reservationFee - dpDue;
  let interest = 0;
  let monthly = 0;

  if (financed > 0 && t.termMonths === 0) {
    const label = BALANCE_LINE[t.balanceThrough ?? "IN_HOUSE"];
    lines.push({ kind: "BALANCE", label, dueOn: t.balanceFirstDue, amount: financed });
  } else if (financed > 0) {
    const n = t.termMonths;
    const i = t.interestRate / 100 / 12;
    if (i === 0) {
      split(financed, n).forEach((amount, k) =>
        lines.push({ kind: "MONTHLY", label: `Month ${k + 1} of ${n}`, dueOn: addMonths(t.balanceFirstDue, k), amount }),
      );
      monthly = Math.floor(financed / n);
    } else {
      // Equal monthly payments on a reducing balance; the last one clears what's left.
      monthly = Math.round((financed * i) / (1 - (1 + i) ** -n));
      let balance = financed;
      for (let k = 0; k < n; k++) {
        const due = Math.round(balance * i);
        const amount = k === n - 1 ? balance + due : monthly;
        balance -= amount - due;
        interest += due;
        lines.push({ kind: "MONTHLY", label: `Month ${k + 1} of ${n}`, dueOn: addMonths(t.balanceFirstDue, k), amount });
      }
    }
  }

  // In date order; reservation first when dates tie.
  const order: Record<ScheduleKind, number> = { RESERVATION: 0, DOWN_PAYMENT: 1, BALANCE: 2, MONTHLY: 2 };
  lines.sort((a, b) => a.dueOn.localeCompare(b.dueOn) || order[a.kind] - order[b.kind]);
  const numbered = lines.map((l, idx) => ({ ...l, number: idx + 1 }));
  const total = numbered.reduce((s, l) => s + l.amount, 0);
  return { lines: numbered, financed: Math.max(financed, 0), interest: interest + dpInterest, dpInterest, dpMonthly, total, monthly };
}

/** Sensible due dates for a reservation made on `reservedOn`. */
export function defaultDates(reservedOn: string, reservationDays: number) {
  const downPaymentFirstDue = addDays(reservedOn, reservationDays);
  return { downPaymentFirstDue, balanceFirstDue: addMonths(downPaymentFirstDue, 1) };
}
