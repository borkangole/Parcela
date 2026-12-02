// What a payment receipt says beyond the payment itself: the amount in words, as written
// on receipts in the Philippines, and which part of the schedule the payment paid for.
import type { AllocatedLine } from "./contracts";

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
  schedule: Pick<AllocatedLine, "number" | "label" | "dueOn" | "amount">[],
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
    if (applied > 0) lines.push({ number: l.number, label: l.label, dueOn: l.dueOn, amount: l.amount, applied, settled: to >= end });
    start = end;
  }
  return { lines, extra: Math.max(0, to - Math.max(start, from)) };
}
