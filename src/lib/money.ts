// Exact peso maths for prices. Pesos are kept as whole centavos (bigint), areas as whole
// thousandths of a square metre, so ₱1,234.56 × 137.000 sq.m. never picks up float errors.
// Shared by the server (which stores the result) and the browser (which previews it).

const ZERO = BigInt(0);
const HUNDRED = BigInt(100);
const THOUSAND = BigInt(1000);

/** "1,500" or "1500.5" → 150050 centavos. Empty or invalid → null. */
export function toCentavos(input: string): bigint | null {
  const s = input.replace(/[,\s₱]/g, "");
  const m = s.match(/^(\d{1,12})(?:\.(\d{1,2}))?$/);
  if (!m) return null;
  return BigInt(m[1]) * HUNDRED + BigInt((m[2] ?? "").padEnd(2, "0"));
}

/** 150050 centavos → "1500.50" (for the database and inputs). */
export function centavosToString(c: bigint): string {
  const whole = c / HUNDRED;
  const cents = (c % HUNDRED).toString().padStart(2, "0");
  return `${whole}.${cents}`;
}

/** 137 or "137.000" sq.m. → 137000 thousandths. */
export function areaToMilli(area: number | string): bigint {
  return BigInt(Math.round(Number(area) * 1000));
}

/** Round a / b to the nearest whole number, halves up (both positive). */
function divRound(a: bigint, b: bigint): bigint {
  return (a * BigInt(2) + b) / (b * BigInt(2));
}

/** Price per sq.m. × area = total price, to the centavo. */
export function totalFromPerSqm(perSqm: bigint, areaMilli: bigint): bigint {
  return divRound(perSqm * areaMilli, THOUSAND);
}

/** Total price ÷ area = price per sq.m., to the centavo. */
export function perSqmFromTotal(total: bigint, areaMilli: bigint): bigint {
  if (areaMilli <= ZERO) return ZERO;
  return divRound(total * THOUSAND, areaMilli);
}
