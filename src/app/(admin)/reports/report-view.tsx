"use client";

// The parts of the Reports page that run in the browser: picking the period, printing,
// and turning a table into a CSV file.
import { Download, Printer } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDayWithYear } from "@/lib/dates";
import { formatNumber, formatPeso, formatPesoExact } from "@/lib/format";
import { type Cell, type CellKind, type Figure, type Period, PRESETS, type Report, type ReportTable, toCsv } from "@/lib/reports";
import { cn } from "@/lib/utils";

// ─────────────────────────── Period ───────────────────────────

const selectClass =
  "h-9 rounded-lg border border-input bg-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm";

export function PeriodPicker({ report, period, today }: { report: string; period: Period; today: string }) {
  const router = useRouter();
  const [custom, setCustom] = useState(period.preset === "custom");
  const [from, setFrom] = useState(period.preset === "all" ? "" : period.from);
  const [to, setTo] = useState(period.preset === "all" ? today : period.to);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor="rp-period" className="sr-only">
        Period
      </label>
      <select
        id="rp-period"
        className={selectClass}
        value={custom ? "custom" : period.preset}
        onChange={(e) => {
          const v = e.target.value;
          if (v === "custom") return setCustom(true);
          setCustom(false);
          router.push(`/reports?r=${report}${v === "this-month" ? "" : `&period=${v}`}`);
        }}
      >
        {PRESETS.map(([id, label]) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
        <option value="custom">Pick dates…</option>
      </select>
      {custom ? (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (from && to) router.push(`/reports?r=${report}&from=${from}&to=${to}`);
          }}
        >
          <label htmlFor="rp-from" className="sr-only">
            From
          </label>
          <Input id="rp-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-auto" />
          <span className="text-[0.8125rem] text-grey">to</span>
          <label htmlFor="rp-to" className="sr-only">
            To
          </label>
          <Input id="rp-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-auto" />
          <Button type="submit" variant="outline" className="h-9" disabled={!from || !to}>
            Show
          </Button>
        </form>
      ) : null}
    </div>
  );
}

export function PrintButton() {
  return (
    <Button variant="outline" className="h-9" onClick={() => window.print()}>
      <Printer />
      Print
    </Button>
  );
}

// ─────────────────────────── The report ───────────────────────────

export function ReportBody({ report, fileStem }: { report: Report; fileStem: string }) {
  return (
    <div className="space-y-6">
      <section
        className={cn(
          "grid grid-cols-1 overflow-hidden rounded-lg border border-border/80 bg-card print:grid-cols-3",
          report.figures.length === 3 && "sm:grid-cols-3",
        )}
      >
        {report.figures.map((f, i) => (
          <FigureTile key={f.label} figure={f} className={i > 0 ? "sm:border-l print:border-l" : undefined} />
        ))}
      </section>
      {report.tables.map((t) => (
        <Table key={t.id} table={t} file={`${t.id}-${fileStem}.csv`} />
      ))}
    </div>
  );
}

function FigureTile({ figure: f, className }: { figure: Figure; className?: string }) {
  return (
    <div className={cn("border-border/80 px-6 py-5 max-sm:not-last:border-b", className)}>
      <p className="font-mono text-[0.6875rem] tracking-[0.14em] text-grey uppercase">{f.label}</p>
      <p
        className={cn(
          "mt-1.5 text-[1.375rem] font-semibold tracking-[-0.01em] tabular-nums",
          f.danger ? "text-cherry" : "text-ink",
        )}
      >
        {f.kind === "money" ? formatPeso(Math.round(f.value / 100)) : formatNumber(f.value)}
      </p>
      {f.note ? <p className="mt-0.5 text-[0.75rem] text-grey">{f.note}</p> : null}
    </div>
  );
}

const right = (k?: CellKind) => k === "money" || k === "number" || k === "area";

function show(v: Cell, kind?: CellKind): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "number") {
    if (kind === "money") return formatPesoExact(v / 100);
    if (kind === "area") return formatNumber(Math.round(v * 100) / 100);
    return formatNumber(v);
  }
  if (kind === "date" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return formatDayWithYear(v);
  return v;
}

function download(table: ReportTable, file: string) {
  // The byte-order mark tells Excel the file is UTF-8, so ₱ and ñ show correctly.
  const blob = new Blob(["﻿" + toCsv(table)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = file;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Table({ table: t, file }: { table: ReportTable; file: string }) {
  const wide = t.columns.length > 6;
  return (
    <section className="min-w-0 rounded-lg border border-border/80 bg-card print:break-inside-auto print:rounded-none print:border-0">
      <div className="flex items-center justify-between gap-3 border-b border-border/80 px-6 py-4 print:px-0">
        <div>
          <h3 className="text-[0.9375rem] font-semibold text-ink">{t.title}</h3>
          {t.note ? <p className="mt-0.5 text-[0.75rem] text-grey">{t.note}</p> : null}
        </div>
        {t.rows.length ? (
          <Button variant="ghost" size="sm" className="shrink-0 print:hidden" onClick={() => download(t, file)}>
            <Download />
            CSV
          </Button>
        ) : null}
      </div>
      {t.rows.length === 0 ? (
        <p className="px-6 py-10 text-center text-[0.875rem] text-grey">{t.empty}</p>
      ) : (
        <div className="relative overflow-x-auto print:overflow-visible">
          <table className={cn("w-full text-[0.8125rem] print:min-w-0 print:text-[0.75rem]", wide ? "min-w-[60rem]" : "min-w-[32rem]")}>
            <thead>
              <tr className="border-b border-border/80 text-left font-mono text-[0.6875rem] tracking-[0.1em] text-grey uppercase">
                {t.columns.map((c, i) => (
                  <th
                    key={c.key}
                    className={cn(
                      "px-3 py-3 font-normal whitespace-nowrap",
                      i === 0 && "pl-6 print:pl-0",
                      i === t.columns.length - 1 && "pr-6 print:pr-0",
                      right(c.kind) && "text-right",
                    )}
                  >
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {t.rows.map((r, ri) => (
                <tr key={ri}>
                  {t.columns.map((c, i) => (
                    <td
                      key={c.key}
                      className={cn(
                        "px-3 py-2.5 whitespace-nowrap text-ink",
                        i === 0 && "pl-6 print:pl-0",
                        i === t.columns.length - 1 && "pr-6 print:pr-0",
                        right(c.kind) && "text-right whitespace-nowrap tabular-nums",
                        c.kind === "date" && "whitespace-nowrap tabular-nums",
                        r[c.key] === null || r[c.key] === 0 ? (right(c.kind) ? "text-silver" : "") : "",
                      )}
                    >
                      {c.kind === "money" && r[c.key] === 0 ? "—" : show(r[c.key], c.kind)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            {t.totals ? (
              <tfoot>
                <tr className="border-t-2 border-ink/80">
                  {t.columns.map((c, i) => (
                    <td
                      key={c.key}
                      className={cn(
                        "px-3 py-3 font-semibold whitespace-nowrap text-ink",
                        i === 0 && "pl-6 print:pl-0",
                        i === t.columns.length - 1 && "pr-6 print:pr-0",
                        right(c.kind) && "text-right whitespace-nowrap tabular-nums",
                      )}
                    >
                      {t.totals![c.key] === undefined ? "" : show(t.totals![c.key], i === 0 ? "text" : c.kind)}
                    </td>
                  ))}
                </tr>
              </tfoot>
            ) : null}
          </table>
        </div>
      )}
    </section>
  );
}
