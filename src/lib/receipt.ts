// What a payment receipt says beyond the payment itself: the amount in words, as written
// on receipts in the Philippines, and which part of the schedule the payment paid for.
import type { AllocatedLine } from "./contracts";
import { formatPesoExact } from "./format";
import type { ScheduleKind } from "./schedule";

const ONES = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const GROUPS = ["", "Thousand", "Million", "Billion"];

/** 0–999 in words: "Two Hundred Seventy-Three". */
function hundreds(n: number): string {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (h) parts.push(`${ONES[h]} Hundred`);
  if (rest >= 20) parts.push(TENS[Math.floor(rest / 10)] + (rest % 10 ? `-${ONES[rest % 10]}` : ""));
  else if (rest) parts.push(ONES[rest]);
  return parts.join(" ");
}

/** A whole number in words: 273600 → "Two Hundred Seventy-Three Thousand Six Hundred". */
export function numberInWords(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "";
  n = Math.floor(n);
  if (n === 0) return "Zero";
  const parts: string[] = [];
  for (let g = 0; n > 0 && g < GROUPS.length; g++) {
    const chunk = n % 1000;
    if (chunk) parts.unshift(GROUPS[g] ? `${hundreds(chunk)} ${GROUPS[g]}` : hundreds(chunk));
    n = Math.floor(n / 1000);
  }
  return parts.join(" ");
}

/** "Twenty Thousand Pesos Only", or "… Pesos and 50/100" with centavos. From centavos. */
export function pesosInWords(cents: number): string {
  const pesos = Math.floor(cents / 100);
  const c = Math.round(cents % 100);
  const word = pesos === 1 ? "Peso" : "Pesos";
  return c ? `${numberInWords(pesos)} ${word} and ${String(c).padStart(2, "0")}/100` : `${numberInWords(pesos)} ${word} Only`;
}

export type AppliedLine = {
  number: number;
  kind: ScheduleKind;
  label: string;
  dueOn: string;
  amount: number; // the line's full amount, centavos
  applied: number; // how much of this payment went to it, centavos
  settled: boolean; // this payment finished paying the line
};

/**
 * Payments pay the schedule oldest-first (see allocate), so a payment covers whatever lay
 * between what was paid before it and what was paid after it. `before` is the verified
 * total paid ahead of this payment. Anything past the last line is extra.
 */
export function appliedTo(
  schedule: Pick<AllocatedLine, "number" | "kind" | "label" | "dueOn" | "amount">[],
  before: number,
  amount: number,
): { lines: AppliedLine[]; extra: number } {
  const from = before;
  const to = before + amount;
  const lines: AppliedLine[] = [];
  let start = 0;
  for (const l of schedule) {
    const end = start + l.amount;
    const applied = Math.max(0, Math.min(end, to) - Math.max(start, from));
    if (applied > 0) lines.push({ number: l.number, kind: l.kind, label: l.label, dueOn: l.dueOn, amount: l.amount, applied, settled: to >= end });
    start = end;
  }
  return { lines, extra: Math.max(0, to - Math.max(start, from)) };
}

// ─────────────────────────── What the payment was for ───────────────────────────
// AAAC's own receipt reads: "This is to acknowledge the receipt of the amount of … from …
// as part of the remaining 64% in the amount of … (PhP …), in … (…) months." These are the
// words after "as": which part of the price the payment went to, worked out from the lines
// it paid. Bold parts are marked so the page can set them like the filled-in blanks.

export type Words = { text: string; strong?: boolean }[];

type Plan = {
  price: number; // centavos
  schedule: Pick<AllocatedLine, "number" | "kind" | "amount">[];
};

const DOWN: ScheduleKind[] = ["RESERVATION", "DOWN_PAYMENT"];
const REST: ScheduleKind[] = ["MONTHLY", "BALANCE"];

/** 36, or 33.3: a share of the price, to one decimal, without a trailing ".0". */
function percent(part: number, price: number): number {
  return price > 0 ? Math.round((part * 1000) / price) / 10 : 0;
}

/** "Six Hundred Forty Thousand Pesos Only (₱640,000.00)" */
function amountWords(cents: number): string {
  return `${pesosInWords(cents)} (${formatPesoExact(cents / 100)})`;
}

/** "Twenty-Four (24) months", "One (1) month" */
function monthsWords(n: number): string {
  return `${numberInWords(n)} (${n}) ${n === 1 ? "month" : "months"}`;
}

/**
 * The words after "as" for a payment that paid `lines` (see appliedTo), or null when it
 * paid none (a voided payment, or one past the full price).
 */
export function purposeWords(plan: Plan, applied: Pick<AppliedLine, "number" | "kind" | "applied" | "settled">[]): Words | null {
  const paidTo = applied.filter((l) => l.applied > 0);
  if (!paidTo.length) return null;

  const sum = (kinds: ScheduleKind[], lines: { kind: ScheduleKind; amount: number }[]) =>
    lines.filter((l) => kinds.includes(l.kind)).reduce((n, l) => n + l.amount, 0);
  const downTotal = sum(DOWN, plan.schedule);
  const restTotal = sum(REST, plan.schedule);
  const months = plan.schedule.filter((l) => l.kind === "MONTHLY").length;
  const downMonths = plan.schedule.filter((l) => l.kind === "DOWN_PAYMENT").length;
  const downPct = percent(downTotal, plan.price);
  const restPct = Math.round((100 - downPct) * 10) / 10;

  const toDown = paidTo.filter((l) => DOWN.includes(l.kind));
  const toRest = paidTo.filter((l) => REST.includes(l.kind));
  const paid = paidTo.reduce((n, l) => n + l.applied, 0);
  // Did this payment finish a part (its last line), having started before it?
  const last = (kinds: ScheduleKind[]) => plan.schedule.filter((l) => kinds.includes(l.kind)).at(-1)?.number;
  const finishes = (kinds: ScheduleKind[], lines: typeof paidTo) =>
    lines.some((l) => l.number === last(kinds) && l.settled);

  const rest: Words = [
    { text: downTotal > 0 ? `the remaining ${restPct}% in the amount of ` : "the full price in the amount of " },
    { text: amountWords(restTotal), strong: true },
    ...(months > 0
      ? [{ text: ", in " }, { text: monthsWords(months), strong: true }]
      : [{ text: ", in one payment" }]),
  ];
  const down: Words = [
    { text: `the ${downPct}% down payment in the amount of ` },
    { text: amountWords(downTotal), strong: true },
    ...(downMonths > 1 ? [{ text: ", in " }, { text: monthsWords(downMonths), strong: true }] : []),
  ];

  if (toDown.length && toRest.length) return [{ text: "the rest of " }, ...down, { text: ", and part of " }, ...rest];
  if (toRest.length) {
    const lead = paid >= restTotal ? "" : finishes(REST, toRest) ? "the last payment of " : "part of ";
    return [{ text: lead }, ...rest];
  }
  // Down payment only. A reservation fee alone is named as one.
  if (toDown.every((l) => l.kind === "RESERVATION")) {
    const hasDown = plan.schedule.some((l) => l.kind === "DOWN_PAYMENT");
    return hasDown ? [{ text: "the reservation fee, part of " }, ...down] : [{ text: "the reservation fee" }];
  }
  return [{ text: paid >= downTotal ? "" : finishes(DOWN, toDown) ? "the rest of " : "part of " }, ...down];
}
