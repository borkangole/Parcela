// The money row at the top of the dashboard. One figure leads: what has actually been
// collected, with its year as a small line and how this month is going. The other three
// (what was sold, what is still owed, what is late) sit beside it, smaller, each a link
// to the contracts behind it.
import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { formatPeso } from "@/lib/format";
import type { getLedger, MonthPoint } from "@/lib/queries/dashboard";
import { cn } from "@/lib/utils";

type Ledger = Awaited<ReturnType<typeof getLedger>>;

const MONTH = new Intl.DateTimeFormat("en-PH", { month: "long", timeZone: "UTC" });
const MON = new Intl.DateTimeFormat("en-PH", { month: "short", timeZone: "UTC" });
const MONTH_YEAR = new Intl.DateTimeFormat("en-PH", { month: "short", year: "numeric", timeZone: "UTC" });
const monthOf = (m: string) => new Date(`${m}-01T00:00:00Z`);

export function MoneyRow({ ledger, trend }: { ledger: Ledger; trend: MonthPoint[] }) {
  const now = trend.at(-1);
  const before = trend.at(-2);
  const thisMonth = now ? MONTH.format(monthOf(now.month)) : "This month";
  const thisMon = now ? MON.format(monthOf(now.month)) : "This month";
  const share = ledger.contractSales ? Math.round((ledger.collectedOnSales / ledger.contractSales) * 100) : 0;
  const late = ledger.pastDue > 0;

  return (
    <section aria-label="Money" className="grid grid-cols-1 gap-3 sm:gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
      {/* The lead figure */}
      <div className="@container flex min-w-0 flex-col rounded-lg border border-border/80 bg-card p-5 sm:p-7">
        <div className="flex items-start justify-between gap-6">
          <div className="min-w-0 @[28rem]:shrink-0">
            <p className="text-[0.8125rem] text-grey">
              Collected <span className="text-grey/70">· verified payments</span>
            </p>
            <p className="mt-2 text-[2.5rem] leading-none font-semibold tracking-[-0.04em] whitespace-nowrap text-ink tabular-nums sm:text-[3.25rem]">
              {formatPeso(ledger.collected)}
            </p>
            {/* How much of what was sold has come in */}
            <div
              className="mt-4 h-1.5 w-full max-w-[20rem] overflow-hidden rounded-full bg-muted"
              role="img"
              aria-label={`${share}% of contract sales collected`}
            >
              <div className="h-full rounded-full bg-ink" style={{ width: `${Math.min(share, 100)}%` }} />
            </div>
            <p className="mt-2 text-[0.8125rem] text-grey">
              {ledger.contractSales === 0 ? "No contracts yet" : `${share}% of contract sales`}
            </p>
          </div>
          <div className="hidden max-w-48 min-w-0 flex-1 text-right @[28rem]:block">
            <p className="text-[0.6875rem] text-grey">Last 12 months</p>
            <Sparkline data={trend} className="mt-3 w-full" />
          </div>
        </div>

        <div className="mt-auto pt-6">
          <div className="grid grid-cols-3 gap-x-4 border-t border-border/70 pt-5 sm:gap-x-6">
            <Small label={`${thisMonth} so far`} short={`${thisMon} so far`} value={formatPeso(now?.collected ?? 0)} />
            <Small label={`Due in ${thisMonth}`} short={`Due in ${thisMon}`} value={formatPeso(now?.scheduled ?? 0)} />
            {before ? (
              <Small
                label={`${MONTH.format(monthOf(before.month))} total`}
                short={`${MON.format(monthOf(before.month))} total`}
                value={formatPeso(before.collected)}
              />
            ) : null}
          </div>
        </div>
      </div>

      {/* The other three: stacked beside it on a wide screen, a row under it on a laptop */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-1">
        <Side
          href="/contracts"
          label="Contract sales"
          value={formatPeso(ledger.contractSales)}
          note={ledger.contracts === 0 ? "None yet" : `${ledger.contracts} ${ledger.contracts === 1 ? "contract" : "contracts"}`}
        />
        <Side href="/contracts" label="Outstanding" value={formatPeso(ledger.outstanding)} note="Still owed" />
        <Side
          href="/contracts?show=behind"
          label="Past due"
          value={formatPeso(ledger.pastDue)}
          note={
            late
              ? `${ledger.pastDueAccounts} ${ledger.pastDueAccounts === 1 ? "account" : "accounts"} behind`
              : "All up to date"
          }
          alert={late}
        />
      </div>
    </section>
  );
}

function Small({ label, short, value }: { label: string; short: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="truncate text-[0.6875rem] text-grey sm:text-[0.75rem]" title={label}>
        <span className="sm:hidden">{short}</span>
        <span className="max-sm:hidden">{label}</span>
      </p>
      <p className="mt-1 truncate text-[0.9375rem] font-semibold tracking-[-0.01em] text-ink tabular-nums sm:text-[1.0625rem]">
        {value}
      </p>
    </div>
  );
}

function Side({
  href,
  label,
  value,
  note,
  alert,
}: {
  href: string;
  label: string;
  value: string;
  note: string;
  alert?: boolean;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "group/side flex min-w-0 flex-row items-end justify-between gap-x-4 gap-y-1 rounded-lg border sm:flex-col sm:items-start sm:justify-start xl:flex-row xl:items-end xl:justify-between bg-card px-5 py-4 transition-[border-color,translate] duration-200 outline-none hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none motion-reduce:hover:translate-y-0",
        alert ? "border-cherry/40 hover:border-cherry" : "border-border/80 hover:border-ink/30",
      )}
    >
      <div className="min-w-0">
        <p className="flex items-center gap-1 text-[0.8125rem] text-grey">
          {label}
          <ArrowUpRight className="size-3 opacity-0 transition-opacity duration-200 group-hover/side:opacity-100 group-focus-visible/side:opacity-100" />
        </p>
        <p
          className={cn(
            "mt-1.5 truncate text-[1.375rem] leading-tight sm:max-lg:text-[1.125rem] font-semibold tracking-[-0.02em] tabular-nums",
            alert ? "text-cherry" : "text-ink",
          )}
        >
          {value}
        </p>
      </div>
      <p className={cn("shrink-0 text-[0.75rem] tabular-nums max-sm:pb-1 xl:pb-1", alert ? "font-medium text-cherry" : "text-grey")}>{note}</p>
    </Link>
  );
}

/** Twelve months of collections as one thin line, this month marked. Hover a month for its figure. */
function Sparkline({ data, className }: { data: MonthPoint[]; className?: string }) {
  const W = 192;
  const H = 56;
  const PAD = 4;
  const values = data.map((d) => d.collected);
  const n = values.length;
  if (n < 2) return null;
  const max = Math.max(...values);
  const x = (i: number) => PAD + (i * (W - PAD * 2)) / (n - 1);
  const y = (v: number) => (max > 0 ? H - PAD - (v / max) * (H - PAD * 2) : H - PAD);
  // Curves that bend between months but never overshoot them (flat tangents at each point).
  const d = values
    .map((v, i) => {
      if (i === 0) return `M${x(0)},${y(v)}`;
      const mid = (x(i - 1) + x(i)) / 2;
      return `C${mid},${y(values[i - 1])} ${mid},${y(v)} ${x(i)},${y(v)}`;
    })
    .join(" ");
  const step = (W - PAD * 2) / (n - 1);
  const first = MONTH_YEAR.format(monthOf(data[0].month));
  const last = MONTH_YEAR.format(monthOf(data[n - 1].month));

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className={cn("h-auto overflow-visible text-ink", className)}
      role="img"
      aria-label={`Collected each month, ${first} to ${last}`}
    >
      <line x1={PAD} x2={W - PAD} y1={H - PAD} y2={H - PAD} className="stroke-border" strokeDasharray="2 3" />
      <path d={d} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={x(n - 1)} cy={y(values[n - 1])} r={3.5} className="fill-ink stroke-card" strokeWidth={2} />
      {data.map((m, i) => (
        <rect key={m.month} x={x(i) - step / 2} y={0} width={step} height={H} fill="transparent">
          <title>{`${MONTH_YEAR.format(monthOf(m.month))}: ${formatPeso(m.collected)}`}</title>
        </rect>
      ))}
    </svg>
  );
}
