import { ArrowUpRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { PageTitle } from "@/components/app/page-header";
import { CollectionsLineChart, SalesBarChart } from "@/components/charts/trend-charts";
import type { MapSite } from "@/components/lots/site-map";
import { AllSitesMapPanel } from "@/components/lots/site-map-panel";
import { STATUS_LABEL, StatusSwatch } from "@/components/lots/lot-status";
import { Skeleton } from "@/components/ui/skeleton";
import { formatLongDate, formatNumber, formatPeso, formatPesoExact } from "@/lib/format";
import { type LotStatus } from "@/components/lots/lot-status";
import { formatDay, todayInManila } from "@/lib/dates";
import { forfeitureLabel, ORDINAL } from "@/lib/notices";
import { getShownProjectIds, getShownProjects } from "@/lib/project";
import { getContracts, getUpcomingDue, getWaitingPayments } from "@/lib/queries/contracts";
import { getPendingReports } from "@/lib/queries/reservations";
import {
  getFollowUpsDue,
  getEndingReservations,
  getTopAgents,
  getLedger,
  getMonthlyTrend,
  getProjectLots,
} from "@/lib/queries/dashboard";
import { cn } from "@/lib/utils";
import { MoneyRow } from "./money";

export const metadata: Metadata = { title: "Dashboard | Parcela" };

export default function DashboardPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <Dashboard />
    </Suspense>
  );
}

/** How many due notices get a line of their own before "3 more". */
const NOTICES_SHOWN = 4;
const ORDER: LotStatus[] = ["SOLD", "RESERVED", "AVAILABLE", "UNAVAILABLE"];


async function Dashboard() {
  await connection();
  const today = todayInManila();
  // The subdivisions this person shows (Settings), all of them by default.
  const [projects, ids] = await Promise.all([getShownProjects(), getShownProjectIds()]);
  const inventories = (await Promise.all(projects.map((p) => getProjectLots(p)))).filter((i) => i !== null);
  if (!inventories.length) {
    return (
      <Panel title="No project yet">
        <p className="text-[0.875rem] text-grey">
          The database has no project. Run <code className="text-ink">npm run db:seed</code> to load the subdivisions.
        </p>
      </Panel>
    );
  }
  const [ledger, due, trend, followUps, reservations, waiting, contractRows, top, reported] = await Promise.all([
    getLedger(ids),
    getUpcomingDue(ids, 7),
    getMonthlyTrend(ids),
    getFollowUpsDue(today),
    getEndingReservations(today, { projectIds: ids }),
    getWaitingPayments(ids),
    getContracts({ projectIds: ids }),
    getTopAgents(today, ids),
    getPendingReports(ids),
  ]);
  // Missed payments in a row, from the Contract to Sell: 2 is one short of a default, 3 is one.
  // Once a notice is due it has its own line below, so it isn't said twice.
  const inDefault = contractRows.filter((r) => r.standing.level === "DEFAULT" && !r.forfeiture?.ready);
  const atRisk = contractRows.filter((r) => r.standing.level === "AT_RISK");

  // Lapsed or in default: a notice to send today, or ready to forfeit. The longest waiting first.
  const noticesDue = contractRows
    .flatMap((r) => (r.forfeiture?.ready ? [{ ...r, forfeiture: r.forfeiture }] : []))
    .sort((a, b) => a.forfeiture.nextOn.localeCompare(b.forfeiture.nextOn));
  // A lapsed reservation is in the notices from then on; only the ones still running show as ending.
  const ending = reservations.filter((r) => r.daysLeft >= 0);

  const counts: Record<LotStatus, number> = { AVAILABLE: 0, RESERVED: 0, SOLD: 0, UNAVAILABLE: 0 };
  for (const i of inventories) for (const s of ORDER) counts[s] += i.counts[s];
  const total = inventories.reduce((n, i) => n + i.total, 0);
  const sites: MapSite[] = inventories.map((i) => ({ slug: i.project.slug, name: i.project.name, placement: i.placement, lots: i.lots }));
  const onHold = inventories.flatMap((i) => i.lots.filter((l) => l.status === "UNAVAILABLE").map((l) => ({ ...l, site: i.project.name })));
  const sold = counts.SOLD;
  const soldShare = total ? Math.round((sold / total) * 100) : 0;
  const salesYear = trend.reduce((n, m) => n + m.sales, 0);
  const collectedYear = trend.reduce((n, m) => n + m.collected, 0);
  const several = inventories.length > 1;

  // On a phone what needs doing comes right after the money; charts and the map come last.
  return (
    <div className="dash-enter flex flex-col gap-6">
      <PageTitle eyebrow="Dashboard" title={several ? "All subdivisions" : inventories[0].project.name}>
        {formatLongDate(new Date())} · {total} saleable lots
        {several ? ` in ${inventories.length} subdivisions: ${inventories.map((i) => i.project.name).join(" and ")}` : ""}
      </PageTitle>

      {/* Row 1: the money, collected first (pulled up so the title's margin and the gap don't add up) */}
      <div className="-mt-6">
        <MoneyRow ledger={ledger} trend={trend} />
      </div>

      {/* Row 2: sales and collections over the year */}
      <div className="grid grid-cols-1 gap-6 max-lg:order-2 lg:grid-cols-2">
        <Panel
          title="Sales per month"
          aside={<span className="text-[0.8125rem] text-grey tabular-nums">{formatPeso(salesYear)} in 12 months</span>}
        >
          <SalesBarChart data={trend} />
        </Panel>
        <Panel
          title="Collections"
          aside={<span className="text-[0.8125rem] text-grey tabular-nums">{formatPeso(collectedYear)} collected in 12 months</span>}
        >
          <CollectionsLineChart data={trend} />
        </Panel>
      </div>

      {/* Row 3: every subdivision on one map */}
      <div className="max-lg:order-3">
        <AllSitesMapPanel sites={sites} />
      </div>

      {/* Row 4: the lots, what's due, and what needs doing */}
      <div className="grid grid-cols-1 gap-6 max-lg:order-1 lg:grid-cols-3">
        <Panel title="Inventory" className="max-lg:order-3">
          <p className="text-[2.75rem] leading-none font-semibold tracking-[-0.03em] text-ink tabular-nums">
            {sold}
            <span className="text-[1.25rem] font-medium tracking-normal text-grey"> / {total} sold</span>
          </p>
          <p className="mt-2 text-[0.8125rem] text-grey">
            {sold === 0 ? "No lots sold yet." : `${soldShare}% of saleable lots are sold.`}
          </p>

          <StatusBar counts={counts} total={total} className="mt-6 h-2" />

          <dl className="mt-6 divide-y divide-border/70">
            {ORDER.map((s) => (
              <div key={s} className="flex items-center justify-between py-2.5 text-[0.875rem]">
                <dt className="flex items-center gap-2.5 text-grey">
                  <StatusSwatch status={s} />
                  {STATUS_LABEL[s]}
                </dt>
                <dd className="font-medium text-ink tabular-nums">{counts[s]}</dd>
              </div>
            ))}
          </dl>

          {/* Each subdivision on its own line */}
          {several ? (
            <div className="mt-6 space-y-4 border-t border-border/70 pt-5">
              {inventories.map((i) => (
                <div key={i.project.slug}>
                  <div className="mb-2 flex items-baseline justify-between gap-3 text-[0.8125rem]">
                    <span className="truncate font-medium text-ink">{i.project.name}</span>
                    <span className="shrink-0 text-grey tabular-nums">
                      {i.counts.SOLD} / {i.total} sold · {i.counts.AVAILABLE} available
                    </span>
                  </div>
                  <StatusBar counts={i.counts} total={i.total} className="h-1.5" />
                </div>
              ))}
            </div>
          ) : null}
        </Panel>

        <Panel title="Due in the next 7 days" aside={<PanelLink href="/payments">Payments</PanelLink>} className="max-lg:order-2">
          {due.length === 0 ? (
            <Empty>Nothing unpaid falls due this week.</Empty>
          ) : (
            <ul className="divide-y divide-border/70">
              {due.map((d, i) => (
                <li key={i} className="flex items-center justify-between gap-4 py-3 text-[0.875rem]">
                  <div className="min-w-0">
                    <Link href={`/contracts/${d.contractId}`} className="block truncate font-medium text-ink underline-offset-4 hover:underline">
                      {d.buyer}
                    </Link>
                    <p className="text-[0.8125rem] text-grey">
                      Lot {d.lot} · {d.label}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-medium text-ink tabular-nums">{formatPeso(Math.round(d.amount / 100))}</p>
                    <p className="text-[0.8125rem] text-grey">{formatDay(d.dueOn)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Needs attention" aside={<PanelLink href="/lots">Lots</PanelLink>} className="max-lg:order-1">
          {onHold.length === 0 &&
          ledger.pastDueAccounts === 0 &&
          followUps === 0 &&
          ending.length === 0 &&
          noticesDue.length === 0 &&
          reported.length === 0 &&
          waiting.count === 0 &&
          inDefault.length === 0 &&
          atRisk.length === 0 ? (
            <Empty>Nothing needs you right now.</Empty>
          ) : (
            <ul className="divide-y divide-border/70">
              {reported.length > 0 && (
                <li className="flex items-start gap-3 py-3 text-[0.875rem]">
                  <span className="mt-1.5 size-2 shrink-0 rounded-full bg-cherry" aria-hidden />
                  <div>
                    <p className="font-medium text-ink">
                      <Link href="/contracts" className="underline-offset-4 hover:underline">
                        {reported.length === 1
                          ? `Lot ${reported[0].lotCode} reported by ${reported[0].agentName.split(" ")[0]}`
                          : `${reported.length} reservations reported by agents`}
                      </Link>
                    </p>
                    <p className="text-[0.8125rem] text-grey">
                      {reported.length === 1 ? `${reported[0].buyerName}. ` : ""}The lot is held until you confirm it or reject it.
                    </p>
                  </div>
                </li>
              )}
              {waiting.count > 0 && (
                <li className="flex items-start gap-3 py-3 text-[0.875rem]">
                  <span className="mt-1.5 size-2 shrink-0 rounded-full bg-ink" aria-hidden />
                  <div>
                    <p className="font-medium text-ink">
                      <Link href="/payments" className="underline-offset-4 hover:underline">
                        {waiting.count} {waiting.count === 1 ? "payment is" : "payments are"} waiting to be verified
                      </Link>
                    </p>
                    <p className="text-[0.8125rem] text-grey">
                      {formatPeso(Math.round(waiting.amount / 100))} in all. Each counts toward its balance once it&apos;s checked.
                    </p>
                  </div>
                </li>
              )}
              {noticesDue.slice(0, NOTICES_SHOWN).map((r) => (
                <li key={r.id} className="flex items-start gap-3 py-3 text-[0.875rem]">
                  <span className="mt-1.5 size-2 shrink-0 rounded-full bg-cherry" aria-hidden />
                  <div>
                    <p className="font-medium text-ink">
                      <Link href={`/contracts/${r.id}#notices`} className="underline-offset-4 hover:underline">
                        {r.forfeiture.next === "FORFEIT"
                          ? `${r.contractNo} can be forfeited`
                          : `${ORDINAL[r.forfeiture.next]} notice due for ${r.contractNo}`}
                      </Link>
                    </p>
                    <p className="text-[0.8125rem] text-grey">
                      {r.buyerName}, Lot {r.lotCode}.{" "}
                      {r.forfeiture.reason === "RESERVATION_LAPSED"
                        ? `Reservation lapsed ${formatDay(r.forfeiture.since)}.`
                        : `In default: ${r.forfeiture.missed} payments missed in a row.`}
                    </p>
                  </div>
                </li>
              ))}
              {noticesDue.length > NOTICES_SHOWN && (
                <li className="py-3 pl-5 text-[0.8125rem]">
                  <Link href="/contracts?show=notices" className="text-grey underline underline-offset-4 hover:text-ink">
                    {noticesDue.length - NOTICES_SHOWN} more with a notice due
                  </Link>
                </li>
              )}
              {inDefault.length > 0 && (
                <li className="flex items-start gap-3 py-3 text-[0.875rem]">
                  <span className="mt-1.5 size-2 shrink-0 rounded-full bg-cherry" aria-hidden />
                  <div>
                    <p className="font-medium text-cherry">
                      <Link href="/contracts?show=behind" className="underline-offset-4 hover:underline">
                        {inDefault.length === 1
                          ? `${inDefault[0].contractNo} is in default`
                          : `${inDefault.length} contracts are in default`}
                      </Link>
                    </p>
                    <p className="text-[0.8125rem] text-grey">
                      {inDefault.length === 1 ? `${inDefault[0].buyerName}, ` : ""}3 or more payments missed in a row.{" "}
                      {inDefault.length === 1 ? forfeitureLabel(inDefault[0].forfeiture!) : "Notices are sent, and the buyers still have time to pay"}.
                    </p>
                  </div>
                </li>
              )}
              {atRisk.length > 0 && (
                <li className="flex items-start gap-3 py-3 text-[0.875rem]">
                  <span className="mt-1.5 size-2 shrink-0 rounded-full border-2 border-cherry" aria-hidden />
                  <div>
                    <p className="font-medium text-ink">
                      <Link href="/contracts?show=behind" className="underline-offset-4 hover:underline">
                        {atRisk.length === 1
                          ? `${atRisk[0].contractNo} is one payment from default`
                          : `${atRisk.length} contracts are one payment from default`}
                      </Link>
                    </p>
                    <p className="text-[0.8125rem] text-grey">
                      {atRisk.length === 1 ? `${atRisk[0].buyerName}: ` : ""}2 payments missed in a row. Call before the next due
                      day.
                    </p>
                  </div>
                </li>
              )}
              {ledger.pastDueAccounts > 0 && (
                <li className="flex items-start gap-3 py-3 text-[0.875rem]">
                  <span className="mt-1.5 size-2 shrink-0 rounded-full bg-cherry" aria-hidden />
                  <div>
                    <p className="font-medium text-ink">
                      {formatPeso(ledger.pastDue)} past due on {ledger.pastDueAccounts}{" "}
                      {ledger.pastDueAccounts === 1 ? "account" : "accounts"}
                    </p>
                    <p className="text-[0.8125rem] text-grey">Follow up before adding penalties.</p>
                  </div>
                </li>
              )}
              {ending.map((r) => (
                <li key={r.id} className="flex items-start gap-3 py-3 text-[0.875rem]">
                  <span className="mt-1.5 size-2 shrink-0 rounded-full border-2 border-cherry" aria-hidden />
                  <div>
                    <p className="font-medium text-ink">
                      <Link href={`/contracts/${r.id}`} className="underline-offset-4 hover:underline">
                        Reservation on Lot {r.lot} ends{" "}
                        {r.daysLeft === 0 ? "today" : r.daysLeft === 1 ? "tomorrow" : `in ${r.daysLeft} days`}
                      </Link>
                    </p>
                    <p className="text-[0.8125rem] text-grey">
                      {r.buyer} · {r.firstDueName} of {formatPesoExact(r.firstDue / 100)} due {formatDay(r.until)}.{" "}
                      {r.agent ? `${r.agent.split(" ")[0]} has the reminder on their phone.` : "Remind the buyer."}
                    </p>
                  </div>
                </li>
              ))}
              {followUps > 0 && (
                <li className="flex items-start gap-3 py-3 text-[0.875rem]">
                  <span className="mt-1.5 size-2 shrink-0 rounded-full bg-ink" aria-hidden />
                  <div>
                    <p className="font-medium text-ink">
                      <Link href="/inquiries?show=due" className="underline-offset-4 hover:underline">
                        {followUps} {followUps === 1 ? "client is" : "clients are"} due a follow-up
                      </Link>
                    </p>
                    <p className="text-[0.8125rem] text-grey">Today or earlier. Agents see theirs on their phones.</p>
                  </div>
                </li>
              )}
              {onHold.map((l) => (
                <li key={l.code} className="flex items-start gap-3 py-3 text-[0.875rem]">
                  <StatusSwatch status="UNAVAILABLE" className="mt-1" />
                  <div>
                    <p className="font-medium text-ink">
                      <Link href={`/lots?lot=${encodeURIComponent(l.code)}`} className="underline-offset-4 hover:underline">
                        Lot {l.code}
                      </Link>{" "}
                      is on hold
                      <span className="font-normal text-grey">
                        {" "}
                        · {l.site} · Block {l.block} · {formatNumber(l.area)} sq.m.
                      </span>
                    </p>
                    {l.notes ? <p className="text-[0.8125rem] text-grey">{l.notes}</p> : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {/* Row 5: the monthly top 5 agents */}
      <TopAgents top={top} />
    </div>
  );
}

/** One bar split by lot status: sold, reserved, available, on hold. */
function StatusBar({ counts, total, className }: { counts: Record<LotStatus, number>; total: number; className?: string }) {
  return (
    <div className={cn("flex overflow-hidden rounded-full bg-muted", className)} aria-hidden>
      {ORDER.map((s) =>
        counts[s] ? (
          <span
            key={s}
            style={{ width: `${(counts[s] / total) * 100}%` }}
            className={cn(
              "h-full",
              s === "SOLD" && "bg-cherry",
              s === "RESERVED" && "bg-ink",
              s === "AVAILABLE" && "bg-silver",
              s === "UNAVAILABLE" && "lot-hatch",
            )}
          />
        ) : null,
      )}
    </div>
  );
}

function Panel({
  title,
  aside,
  className,
  children,
}: {
  title: string;
  aside?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  // A column, so a chart can grow to fill a panel that's stretched to match its neighbour.
  return (
    <section className={cn("flex min-w-0 flex-col rounded-lg border border-border/80 bg-card p-5 sm:p-6", className)}>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[0.875rem] font-semibold text-ink">{title}</h2>
        {aside}
      </div>
      <div className="min-h-0 flex-1">{children}</div>
    </section>
  );
}

const monthName = (firstDay: string) =>
  new Date(`${firstDay}T12:00:00+08:00`).toLocaleString("en-PH", { month: "long", timeZone: "Asia/Manila" });

/** The monthly top 5, for incentives and awards: this month so far, and last month's final list. */
function TopAgents({ top }: { top: Awaited<ReturnType<typeof getTopAgents>> }) {
  const lists = [
    [`${monthName(top.monthStart)} so far`, top.thisMonth],
    [monthName(top.lastMonthStart), top.lastMonth],
  ] as const;
  return (
    <Panel title="Top agents" aside={<PanelLink href="/agents">Agents</PanelLink>} className="max-lg:order-4">
      <div className="grid gap-x-10 gap-y-6 md:grid-cols-2">
        {lists.map(([label, rows]) => (
          <div key={label}>
            <h3 className="mb-1 font-mono text-[0.6875rem] tracking-[0.14em] text-grey uppercase">{label}</h3>
            {rows.length === 0 ? (
              <p className="py-3 text-[0.8125rem] text-grey">No sales yet.</p>
            ) : (
              <ol className="divide-y divide-border/70">
                {rows.map((r, i) => (
                  <li key={r.id} className="flex items-center gap-3 py-2.5 text-[0.875rem]">
                    <span
                      className={cn(
                        "flex size-6 shrink-0 items-center justify-center rounded-full text-[0.75rem] font-semibold tabular-nums",
                        i === 0 ? "bg-ink text-white" : "bg-muted text-ink",
                      )}
                    >
                      {i + 1}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-medium text-ink">{r.name}</span>
                    <span className="shrink-0 text-right text-[0.8125rem] text-grey tabular-nums">
                      {r.sales} {r.sales === 1 ? "sale" : "sales"} · {formatPeso(Math.round(r.value / 100))}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        ))}
      </div>
      {top.quiet.length ? (
        <p className="mt-4 border-t border-border/70 pt-3 text-[0.8125rem] text-grey">
          No sale yet this month: {top.quiet.join(", ")}.
        </p>
      ) : null}
    </Panel>
  );
}

function PanelLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="group/link flex items-center gap-1 rounded-sm text-[0.8125rem] text-grey transition-colors outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
      <ArrowUpRight className="size-3.5 transition-transform duration-200 group-hover/link:translate-x-0.5 group-hover/link:-translate-y-0.5" />
    </Link>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-md bg-muted/60 px-4 py-6 text-center text-[0.8125rem] text-grey">{children}</p>;
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="mb-8 space-y-3">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-8 w-64" />
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <Skeleton className="h-[17rem] rounded-lg" />
        <div className="grid gap-4 sm:grid-cols-3 xl:grid-cols-1">
          <Skeleton className="h-[5.25rem] rounded-lg" />
          <Skeleton className="h-[5.25rem] rounded-lg" />
          <Skeleton className="h-[5.25rem] rounded-lg" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Skeleton className="h-[22rem] rounded-lg" />
        <Skeleton className="h-[22rem] rounded-lg" />
      </div>
    </div>
  );
}
