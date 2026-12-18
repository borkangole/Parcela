// The 3 notices before AAAC takes a lot back. From the meeting with the owner (Dec 2026): a
// reservation or sale is never forfeited straight away. The buyer gets a 1st notice, a 2nd one
// 5 days later and a 3rd one 10 days after the first (Settings); only then can an admin forfeit.
// Nothing here happens by itself: Parcela says what's due, and a person sends it.
// Shared by the server and the browser.
import { amountToStart, type AllocatedLine, type ContractStatus, type Standing } from "./contracts";
import { addDays, formatDay } from "./dates";

export type NoticeReason = "RESERVATION_LAPSED" | "PAYMENTS_MISSED";
export type NoticeNumber = 1 | 2 | 3;

export const NOTICE_DELIVERIES = ["HAND", "REGISTERED_MAIL", "COURIER", "MESSAGE"] as const;
export type NoticeDelivery = (typeof NOTICE_DELIVERIES)[number];
export const NOTICE_DELIVERY_LABEL: Record<NoticeDelivery, string> = {
  HAND: "By hand",
  REGISTERED_MAIL: "Registered mail",
  COURIER: "Courier",
  MESSAGE: "Email or text",
};

export const ORDINAL: Record<NoticeNumber, string> = { 1: "1st", 2: "2nd", 3: "3rd" };

export type Notice = {
  id: string;
  number: NoticeNumber;
  reason: NoticeReason;
  since: string; // YYYY-MM-DD
  amountDue: number; // centavos
  missedPayments: number | null;
  issuedOn: string;
  nextOn: string; // the next step may happen from this day; the buyer pays by the day before
  delivery: NoticeDelivery;
  issuedBy: string | null;
};

/** Why a contract can be forfeited at all, or null when it can't. */
export type ForfeitureCase = {
  reason: NoticeReason;
  since: string;
  amount: number; // centavos the buyer must pay to stop it
  missed: number | null;
};

/**
 * Notices start the day after a reservation's hold ends without the first down payment, or once
 * a paying contract is in default: 3 payments missed in a row, as AAAC's Contract to Sell says.
 */
export function forfeitureCase(
  c: { status: ContractStatus; reservationExpiresOn: string | null; lines: AllocatedLine[]; paid: number; standing: Standing },
  today: string,
): ForfeitureCase | null {
  if (c.status === "RESERVED" && c.reservationExpiresOn && c.reservationExpiresOn < today) {
    const amount = Math.max(amountToStart(c.lines) - c.paid, 0);
    return { reason: "RESERVATION_LAPSED", since: c.reservationExpiresOn, amount, missed: null };
  }
  if (c.status === "ACTIVE" && c.standing.level === "DEFAULT") {
    const amount = c.lines.filter((l) => l.state === "LATE").reduce((s, l) => s + l.amount - l.paid, 0);
    return { reason: "PAYMENTS_MISSED", since: c.standing.firstMissedOn!, amount, missed: c.standing.missed };
  }
  return null;
}

export type Forfeiture = ForfeitureCase & {
  sent: Notice[]; // this case's notices, 1st to 3rd
  next: NoticeNumber | "FORFEIT";
  nextOn: string; // the first day the next step may happen
  ready: boolean; // that day has come
};

/** Where a case stands: the notices sent for it, and what comes next and when. */
export function forfeitureOf(found: ForfeitureCase | null, notices: Notice[], today: string): Forfeiture | null {
  if (!found) return null;
  // Notices from an earlier case (since paid or extended) don't count toward this one.
  const sent = notices
    .filter((n) => n.reason === found.reason && n.since === found.since)
    .sort((a, b) => a.number - b.number);
  const last = sent.at(-1);
  const nextOn = last ? last.nextOn : addDays(found.since, 1);
  const next = !last ? 1 : last.number === 3 ? "FORFEIT" : ((last.number + 1) as NoticeNumber);
  return { ...found, sent, next, nextOn, ready: nextOn <= today };
}

/**
 * When the step after a notice may happen. Counted from the 1st notice, as the owner set it; if
 * the 2nd went out late, the 3rd still waits the same number of days after it, so a buyer never
 * gets less time to pay.
 */
export function nextStepOn(
  number: NoticeNumber,
  today: string,
  firstIssuedOn: string,
  days: { secondNoticeDays: number; thirdNoticeDays: number; finalNoticeDays: number },
): string {
  if (number === 1) return addDays(today, days.secondNoticeDays);
  if (number === 3) return addDays(today, days.finalNoticeDays);
  const planned = addDays(firstIssuedOn, days.thirdNoticeDays);
  const atLeast = addDays(today, days.thirdNoticeDays - days.secondNoticeDays);
  return planned > atLeast ? planned : atLeast;
}

/** "1st notice due", "Ready to forfeit", "2nd notice sent · 3rd on Tue, Dec 23": for lists. */
export function forfeitureLabel(f: Forfeiture): string {
  if (f.ready) return f.next === "FORFEIT" ? "Ready to forfeit" : `${ORDINAL[f.next]} notice due`;
  const last = f.sent.at(-1)!;
  return `${ORDINAL[last.number]} notice sent · ${f.next === "FORFEIT" ? "can forfeit" : ORDINAL[f.next]} ${formatDay(f.nextOn)}`;
}

/**
 * Has the buyer paid two years' worth of installments? Then the Maceda Law (RA 6552) gives them
 * back at least half of what they paid, so the payments can't simply be kept.
 */
export function paidTwoYears(lines: AllocatedLine[], paid: number, monthly: number): boolean {
  const months = lines.filter((l) => l.kind !== "RESERVATION" && l.state === "PAID").length;
  return months >= 24 || (monthly > 0 && paid >= monthly * 24);
}
