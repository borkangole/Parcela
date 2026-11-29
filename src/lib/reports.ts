// Report shapes and periods, shared by the server (which builds reports) and the browser
// (which shows them and turns tables into CSV files). Money is in centavos, as everywhere.
import { addMonths } from "./schedule";

export const REPORTS = [
  { id: "sales", label: "Sales", period: true },
  { id: "collections", label: "Collections", period: true },
  { id: "receivables", label: "Receivables", period: false },
  { id: "inventory", label: "Inventory", period: false },
  { id: "commissions", label: "Commissions", period: true },
] as const;
export type ReportId = (typeof REPORTS)[number]["id"];

export type CellKind = "text" | "money" | "number" | "date" | "area";
export type Column = { key: string; label: string; kind?: CellKind };
export type Cell = string | number | null;
export type ReportTable = {
  id: string;
  title: string;
  note?: string;
  columns: Column[];
  rows: Record<string, Cell>[];
  totals?: Record<string, Cell>;
  empty: string;
};
export type Figure = { label: string; value: number; kind: "money" | "number"; note?: string; danger?: boolean };
export type Report = { id: ReportId; title: string; summary: string; figures: Figure[]; tables: ReportTable[] };

// ─────────────────────────── Periods ───────────────────────────

export const PRESETS = [
  ["this-month", "This month"],
  ["last-month", "Last month"],
  ["this-quarter", "This quarter"],
  ["this-year", "This year"],
  ["all", "All time"],
] as const;
export type Preset = (typeof PRESETS)[number][0];
export type Period = { from: string; to: string; preset: Preset | "custom" };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const lastDayOf = (firstOfMonth: string) => {
  const next = addMonths(firstOfMonth, 1);
  const d = new Date(`${next}T00:00:00Z`);
  d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
};

export function presetRange(preset: Preset, today: string): { from: string; to: string } {
  const [y, m] = today.split("-").map(Number);
  const month = `${today.slice(0, 7)}-01`;
  switch (preset) {
    case "this-month":
      return { from: month, to: lastDayOf(month) };
    case "last-month": {
      const first = addMonths(month, -1);
      return { from: first, to: lastDayOf(first) };
    }
    case "this-quarter": {
      const q = `${y}-${String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, "0")}-01`;
      return { from: q, to: lastDayOf(addMonths(q, 2)) };
    }
    case "this-year":
      return { from: `${y}-01-01`, to: `${y}-12-31` };
    case "all":
      return { from: "2000-01-01", to: `${y + 50}-12-31` };
  }
}

/** The period from the address: ?period=last-month, or ?from=…&to=…; this month by default. */
export function readPeriod(params: Record<string, string | string[] | undefined>, today: string): Period {
  const one = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : undefined);
  const from = one("from");
  const to = one("to");
  if (from && to && DAY.test(from) && DAY.test(to)) {
    return from <= to ? { from, to, preset: "custom" } : { from: to, to: from, preset: "custom" };
  }
  const preset = (PRESETS.find(([p]) => p === one("period"))?.[0] ?? "this-month") as Preset;
  return { ...presetRange(preset, today), preset };
}

// ─────────────────────────── CSV ───────────────────────────

function csvValue(v: Cell, kind: CellKind | undefined): string {
  if (v === null || v === undefined) return "";
  const s = kind === "money" && typeof v === "number" ? (v / 100).toFixed(2) : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** A table as CSV text that Excel and Google Sheets open as-is (peso amounts as plain numbers). */
export function toCsv(table: ReportTable): string {
  const head = table.columns.map((c) => csvValue(c.label, "text")).join(",");
  const body = table.rows.map((r) => table.columns.map((c) => csvValue(r[c.key], c.kind)).join(","));
  const total = table.totals ? [table.columns.map((c) => csvValue(table.totals![c.key] ?? null, c.kind)).join(",")] : [];
  return [head, ...body, ...total].join("\r\n");
}
