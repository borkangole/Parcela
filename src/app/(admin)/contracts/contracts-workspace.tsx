"use client";

// The Contracts page body: filters and the table. Each row opens the contract's own page.
import { ChevronRight, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Chip, Chips } from "@/components/app/chips";
import { ContractStatusBadge, ForfeitureNote, StandingBadge } from "@/components/contracts/contract-status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ContractStatus } from "@/lib/contracts";
import { describeFollowUp, formatDay } from "@/lib/dates";
import { formatPeso } from "@/lib/format";
import type { ContractRow } from "@/lib/queries/contracts";
import { cn } from "@/lib/utils";
import { matchesLotCode } from "@/data/projects";

// "BEHIND": paying contracts with missed payments, the ones to call first.
// "NOTICES": lapsed or in default, in the middle of the 3 notices.
export type Show = "OPEN" | ContractStatus | "BEHIND" | "NOTICES" | "ALL";
const peso = (c: number) => formatPeso(Math.round(c / 100));

export function ContractsWorkspace({
  contracts,
  today,
  initialShow = "OPEN",
}: {
  contracts: ContractRow[];
  today: string;
  initialShow?: Show;
}) {
  const router = useRouter();
  const [show, setShow] = useState<Show>(initialShow);
  const [query, setQuery] = useState("");

  const match = (r: ContractRow, s: Show) =>
    s === "ALL"
      ? true
      : s === "OPEN"
        ? r.status !== "CANCELLED"
        : s === "BEHIND"
          ? r.standing.level !== "GOOD"
          : s === "NOTICES"
            ? r.forfeiture !== null
            : r.status === s;
  const count = (s: Show) => contracts.filter((r) => match(r, s)).length;
  const q = query.trim().toLowerCase();
  const found = contracts.filter(
    (r) =>
      match(r, show) &&
      (!q ||
        r.buyerName.toLowerCase().includes(q) ||
        r.coBuyerNames.some((n) => n.toLowerCase().includes(q)) ||
        r.contractNo.toLowerCase().includes(q) ||
        matchesLotCode(r.lotCode, q) ||
        (r.agentName ?? "").toLowerCase().includes(q)),
  );
  // Missed payments: the most missed first, so the calls start with the accounts in default.
  // Notices: what's due longest first.
  const shown =
    show === "BEHIND"
      ? [...found].sort((a, b) => b.standing.missed - a.standing.missed)
      : show === "NOTICES"
        ? [...found].sort((a, b) => a.forfeiture!.nextOn.localeCompare(b.forfeiture!.nextOn))
        : found;

  const filters: [Show, string][] = [
    ["OPEN", "Open"],
    ["RESERVED", "Reserved"],
    ["ACTIVE", "Paying"],
    ["BEHIND", "Missed payments"],
    ["NOTICES", "Notices"],
    ["COMPLETED", "Fully paid"],
    ["CANCELLED", "Cancelled"],
    ["ALL", "All"],
  ];

  return (
    <section className="min-w-0 rounded-lg border border-border/80 bg-card">
      <div className="flex flex-col gap-4 border-b border-border/80 p-6 xl:flex-row xl:items-center xl:justify-between">
        <Chips label="Show">
          {filters.map(([s, label]) => (
            <Chip key={s} active={show === s} onClick={() => setShow(s)} count={count(s)}>
              {label}
            </Chip>
          ))}
        </Chips>
        <div className="flex gap-2">
          <div className="relative w-full sm:w-56">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-grey" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buyer, lot, agent or CP-…"
              aria-label="Find a contract"
              className="h-9 pl-8"
            />
          </div>
          <Button className="h-9" nativeButton={false} render={<Link href="/contracts/new" />}>
            <Plus />
            Reserve a lot
          </Button>
        </div>
      </div>

      {shown.length === 0 ? (
        <p className="px-6 py-14 text-center text-[0.875rem] text-grey">
          {contracts.length === 0
            ? "No contracts yet. Reserve a lot from here, from the Lots page, or from an inquiry."
            : "No contracts match."}
        </p>
      ) : (
        <>
          {/* Phone: one card per contract, with what's owed next */}
          <ul className="divide-y divide-border/60 md:hidden">
            {shown.map((r) => {
              const pct = r.total ? Math.min(100, Math.round((r.paid / r.total) * 100)) : 0;
              return (
                <li key={r.id}>
                  <Link href={`/contracts/${r.id}`} className="block px-6 py-4 transition-colors active:bg-muted/60">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="font-medium text-ink tabular-nums">{r.contractNo}</p>
                      <span className="flex items-center gap-2">
                        <StandingBadge standing={r.standing} />
                        <ContractStatusBadge status={r.status} forfeited={r.forfeited} />
                      </span>
                    </div>
                    <p className="mt-1 text-[0.875rem] text-ink">
                      {r.buyerName}
                      {r.coBuyerNames.length ? <span className="text-grey"> +{r.coBuyerNames.length}</span> : null}
                      <span className="text-grey"> · Lot {r.lotCode}</span>
                    </p>
                    <div className="mt-2.5 flex items-center gap-3">
                      <PaidBar pct={pct} row={r} className="flex-1" />
                      <p className="text-[0.75rem] text-grey tabular-nums">
                        {peso(r.paid)} of {peso(r.total)}
                      </p>
                    </div>
                    {r.late > 0 ? (
                      <p className="mt-1.5 text-[0.8125rem] font-medium text-cherry tabular-nums">{peso(r.late)} late</p>
                    ) : r.next ? (
                      <p className="mt-1.5 text-[0.8125rem] text-grey tabular-nums">
                        Next: <span className="text-ink">{peso(r.next.amount)}</span> · {r.next.label} · {formatDay(r.next.dueOn)}
                      </p>
                    ) : null}
                    <ForfeitureNote forfeiture={r.forfeiture} className="mt-1" />
                  </Link>
                </li>
              );
            })}
          </ul>
          <div className="relative hidden overflow-x-auto md:block">
            <table className="w-full min-w-[56rem] text-[0.875rem]">
              <thead>
                <tr className="border-b border-border/80 text-left font-mono text-[0.6875rem] tracking-[0.14em] text-grey uppercase">
                  <th className="py-3 pr-3 pl-6 font-normal">Contract</th>
                  <th className="px-3 py-3 font-normal">Buyer</th>
                  <th className="px-3 py-3 font-normal">Lot</th>
                  <th className="px-3 py-3 text-right font-normal">Price</th>
                  <th className="px-3 py-3 font-normal">Paid</th>
                  <th className="px-3 py-3 font-normal">Next due</th>
                  <th className="px-3 py-3 font-normal">Status</th>
                  <th className="py-3 pr-6 pl-3">
                    <span className="sr-only">Open</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {shown.map((r) => {
                  const pct = r.total ? Math.min(100, Math.round((r.paid / r.total) * 100)) : 0;
                  const expiring =
                    r.status === "RESERVED" && r.reservationExpiresOn ? describeFollowUp(r.reservationExpiresOn, today) : null;
                  return (
                    <tr
                      key={r.id}
                      onClick={() => router.push(`/contracts/${r.id}`)}
                      className="group cursor-pointer transition-colors hover:bg-muted/50"
                    >
                      <td className="py-3 pr-3 pl-6">
                        <Link
                          href={`/contracts/${r.id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="rounded-sm font-medium text-ink tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {r.contractNo}
                        </Link>
                        <p className="mt-0.5 text-[0.75rem] text-grey">{formatDay(r.reservedOn)}</p>
                      </td>
                      <td className="px-3 py-3">
                        <p className="text-ink" title={[r.buyerName, ...r.coBuyerNames].join(", ")}>
                          {r.buyerName}
                          {r.coBuyerNames.length ? <span className="text-grey"> +{r.coBuyerNames.length}</span> : null}
                        </p>
                        <p className="mt-0.5 text-[0.75rem] text-grey">{r.agentName ?? "Direct sale"}</p>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-ink tabular-nums">{r.lotCode}</td>
                      <td className="px-3 py-3 text-right text-ink tabular-nums">{peso(r.price)}</td>
                      <td className="w-40 px-3 py-3">
                        <PaidBar pct={pct} row={r} />
                        <p className="mt-1 text-[0.75rem] text-grey tabular-nums">
                          {peso(r.paid)} of {peso(r.total)}
                        </p>
                      </td>
                      <td className="px-3 py-3">
                        {r.late > 0 ? (
                          <p className="font-medium text-cherry tabular-nums">{peso(r.late)} late</p>
                        ) : r.next ? (
                          <p className="text-ink tabular-nums">{peso(r.next.amount)}</p>
                        ) : (
                          <p className="text-silver">—</p>
                        )}
                        {r.next ? (
                          <p className="mt-0.5 text-[0.75rem] text-grey">
                            {r.next.label} · {formatDay(r.next.dueOn)}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-3 py-3">
                        <ContractStatusBadge status={r.status} forfeited={r.forfeited} />
                        <StandingBadge standing={r.standing} className="mt-1" />
                        {expiring ? (
                          <p className={cn("mt-0.5 text-[0.75rem]", expiring.late ? "text-cherry" : "text-grey")}>
                            {expiring.late ? "Reservation lapsed" : `Holds until ${formatDay(r.reservationExpiresOn!)}`}
                          </p>
                        ) : null}
                        <ForfeitureNote forfeiture={r.forfeiture} className="mt-0.5" />
                      </td>
                      <td className="py-3 pr-6 pl-3 text-right">
                        <ChevronRight className="ml-auto size-4 text-silver transition-transform group-hover:translate-x-0.5 group-hover:text-ink" />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

/**
 * How much is paid, with a tick at the contract's possession point (60% of the price in
 * Costa Preciosa) so it's plain how close a buyer is to taking the lot.
 */
function PaidBar({ pct, row, className }: { pct: number; row: ContractRow; className?: string }) {
  const p = row.possession;
  const at = p && row.total ? Math.min(100, (p.threshold / row.total) * 100) : null;
  return (
    <div className={cn("relative", className)}>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-ink" style={{ width: `${pct}%` }} />
      </div>
      {at !== null && !p!.reached ? (
        <span
          title={`Possession at ${p!.percent}% paid`}
          aria-hidden
          className="absolute top-1/2 h-3 w-0.5 -translate-y-1/2 rounded-full bg-cherry"
          style={{ left: `${at}%` }}
        />
      ) : null}
    </div>
  );
}
