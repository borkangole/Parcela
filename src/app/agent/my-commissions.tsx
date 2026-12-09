// On the agent's phone: what their sales have earned them. Read only; the office pays out.
import { COMMISSION_STATUS_LABEL } from "@/lib/commissions";
import { formatDay } from "@/lib/dates";
import { formatPeso, formatPesoExact } from "@/lib/format";
import type { CommissionRow } from "@/lib/queries/commissions";
import { cn } from "@/lib/utils";

export function MyCommissions({ rows }: { rows: CommissionRow[] }) {
  const live = rows.filter((r) => r.status !== "CANCELLED");
  if (live.length === 0) return null;
  const sum = (s: CommissionRow["status"]) => live.filter((r) => r.status === s).reduce((t, r) => t + r.amount, 0);
  const figures = [
    ["Ready to be paid", sum("ELIGIBLE")],
    ["Not earned yet", sum("PENDING")],
    ["Paid to you", sum("PAID")],
  ] as const;

  return (
    <section aria-labelledby="my-commissions" className="rounded-lg border border-border/80 bg-card">
      <h2 id="my-commissions" className="px-4 pt-4 font-mono text-[0.6875rem] tracking-[0.14em] text-grey uppercase">
        My commissions
      </h2>
      <dl className="grid grid-cols-3 gap-2 px-4 pt-2 pb-4">
        {figures.map(([label, value]) => (
          <div key={label}>
            <dt className="text-[0.6875rem] leading-tight text-grey">{label}</dt>
            <dd className="mt-1 text-[1rem] font-semibold text-ink tabular-nums">{formatPeso(Math.round(value / 100))}</dd>
          </div>
        ))}
      </dl>
      <ul className="divide-y divide-border/60 border-t border-border/80">
        {live.slice(0, 6).map((r) => (
          <li key={r.id} className="flex items-start justify-between gap-3 px-4 py-3 text-[0.8125rem]">
            <div className="min-w-0">
              <p className="truncate text-ink">
                Lot {r.lotCode} · {r.buyerName}
              </p>
              {r.role === "LEAD" ? (
                <p className="truncate text-[0.75rem] text-grey">Your team&apos;s sale, by {r.sellerName ?? "a team member"}</p>
              ) : null}
              <p className="mt-0.5 text-[0.75rem] text-grey">
                {r.status === "PAID" && r.paidOn
                  ? `Paid ${formatDay(r.paidOn)}`
                  : r.status === "PENDING"
                    ? `${formatPesoExact(Math.max(r.needed - r.paid, 0) / 100)} more from the buyer`
                    : COMMISSION_STATUS_LABEL[r.status]}
              </p>
            </div>
            <p className={cn("shrink-0 font-medium tabular-nums", r.status === "PENDING" ? "text-grey" : "text-ink")}>
              {formatPesoExact(r.amount / 100)}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
