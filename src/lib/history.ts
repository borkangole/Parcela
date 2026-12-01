// The History page's filters, shared by the server (to query) and the filter bar (to show).
import { addDays } from "./dates";

export const HISTORY_KINDS = [
  ["lots", "Lots"],
  ["contracts", "Contracts"],
  ["payments", "Payments"],
  ["inquiries", "Inquiries"],
  ["commissions", "Commissions"],
  ["people", "People"],
  ["calendar", "Calendar"],
  ["settings", "Settings"],
] as const;

export type HistoryKind = (typeof HISTORY_KINDS)[number][0];

export const HISTORY_PAGE_SIZE = 50;

export type HistoryFilters = {
  kind: HistoryKind | null;
  who: string | null; // a user id
  from: string | null; // Manila day, inclusive
  to: string | null; // Manila day, inclusive
  q: string;
  page: number; // from 1
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const one = (v: unknown) => (Array.isArray(v) ? v[0] : v);

/** Read the address bar. Anything odd is dropped, never an error. */
export function readHistoryFilters(params: Record<string, string | string[] | undefined>): HistoryFilters {
  const kind = one(params.kind);
  const who = one(params.who);
  let from = one(params.from);
  let to = one(params.to);
  const q = one(params.q);
  const page = Number(one(params.page));
  from = typeof from === "string" && DAY.test(from) ? from : undefined;
  to = typeof to === "string" && DAY.test(to) ? to : undefined;
  // A range typed backwards still means the days between.
  if (from && to && from > to) [from, to] = [to, from];
  return {
    kind: HISTORY_KINDS.some(([k]) => k === kind) ? (kind as HistoryKind) : null,
    who: typeof who === "string" && who.length > 0 && who.length < 100 ? who : null,
    from: from ?? null,
    to: to ?? null,
    q: typeof q === "string" ? q.trim().slice(0, 100) : "",
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
}

/** The address for these filters, leaving out the defaults. */
export function historyHref(f: Partial<HistoryFilters>): string {
  const p = new URLSearchParams();
  if (f.kind) p.set("kind", f.kind);
  if (f.who) p.set("who", f.who);
  if (f.from) p.set("from", f.from);
  if (f.to) p.set("to", f.to);
  if (f.q) p.set("q", f.q);
  if (f.page && f.page > 1) p.set("page", String(f.page));
  const s = p.toString();
  return s ? `/history?${s}` : "/history";
}

/** Quick ranges for the date filter, ending today. */
export function lastDays(today: string, n: number): { from: string; to: string } {
  return { from: addDays(today, -(n - 1)), to: today };
}
