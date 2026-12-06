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
import { formatLongDate, formatNumber, formatPeso, formatShortDate } from "@/lib/format";
import { type LotStatus } from "@/components/lots/lot-status";
import { formatDay, todayInManila } from "@/lib/dates";
import { getShownProjectIds, getShownProjects } from "@/lib/project";
import { getContracts, getUpcomingDue, getWaitingPayments } from "@/lib/queries/contracts";
import {
  getFollowUpsDue,
  getLapsedReservations,
  getLedger,
  getMonthlyTrend,
  getProjectLots,
} from "@/lib/queries/dashboard";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Dashboard | Parcela" };

export default function DashboardPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <Dashboard />
    </Suspense>
  );
}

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
  const [ledger, due, trend, followUps, lapsed, waiting, contractRows] = await Promise.all([
    getLedger(ids),
    getUpcomingDue(ids, 7),
    getMonthlyTrend(ids),
    getFollowUpsDue(today),
    getLapsedReservations(today, ids),
    getWaitingPayments(ids),
    getContracts({ projectIds: ids }),
  ]);
  // Missed payments in a row, from the Contract to Sell: 2 is one short of a default, 3 is one.
  const inDefault = contractRows.filter((r) => r.standing.level === "DEFAULT");
  const atRisk = contractRows.filter((r) => r.standing.level === "AT_RISK");

  const counts: Record<LotStatus, number> = { AVAILABLE: 0, RESERVED: 0, SOLD: 0, UNAVAILABLE: 0 };
  for (const i of inventories) for (const s of ORDER) counts[s] += i.counts[s];
  const total = inventories.reduce((n, i) => n + i.total, 0);
  const sites: MapSite[] = inventories.map((i) => ({ slug: i.project.slug, name: i.project.name, placement: i.placement, lots: i.lots }));
  const onHold = inventories.flatMap((i) => i.lots.filter((l) => l.status === "UNAVAILABLE").map((l) => ({ ...l, site: i.project.name })));
  const sold = counts.SOLD;
  const soldShare = total ? Math.round((sold / total) * 100) : 0;
  const salesYear = trend.reduce((n, m) => n + m.sales, 0);
  const collectedYear = trend.reduce((n, m) => n + m.collected, 0);
  const collectedShare = ledger.contractSales ? Math.round((ledger.collected / ledger.contractSales) * 100) : 0;
  const several = inventories.length > 1;

  // On a phone what needs doing comes right after the money; charts and the map come last.
  return (
    <div className="dash-enter flex flex-col gap-6">
      <PageTitle eyebrow="Dashboard" title={several ? "All subdivisions" : inventories[0].project.name}>
        {formatLongDate(new Date())} · {total} saleable lots
        {several ? ` in ${inventories.length} subdivisions: ${inventories.map((i) => i.project.name).join(" and ")}` : ""}
      </PageTitle>

      {/* Row 1: the money ledger (pulled up so the title's margin and the gap don't add up) */}
      <section aria-label="Money" className="-mt-6 grid grid-cols-2 overflow-hidden rounded-lg border border-border/80 bg-card lg:grid-cols-4">
        <Figure label="Contract sales" value={formatPeso(ledger.contractSales)}>
          {ledger.contracts === 0 ? "No contracts yet" : `${ledger.contracts} active ${ledger.contracts === 1 ? "contract" : "contracts"}`}
        </Figure>
        <Figure label="Collected" value={formatPeso(ledger.collected)}>
          {ledger.contractSales ? `${collectedShare}% of contract sales` : "Verified payments only"}
        </Figure>
        <Figure label="Outstanding" value={formatPeso(ledger.outstanding)}>
          Still owed by buyers
        </Figure>
        <Figure label="Past due" value={formatPeso(ledger.pastDue)} alert={ledger.pastDue > 0}>
          {ledger.pastDueAccounts === 0
            ? "Every account is up to date"
            : `${ledger.pastDueAccounts} ${ledger.pastDueAccounts === 1 ? "account" : "accounts"} behind`}
        </Figure>
      </section>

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
          lapsed.length === 0 &&
          waiting.count === 0 &&
          inDefault.length === 0 &&
          atRisk.length === 0 ? (
            <Empty>Nothing needs you right now.</Empty>
          ) : (
            <ul className="divide-y divide-border/70">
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
                      {inDefault.length === 1 ? `${inDefault[0].buyerName}, ` : ""}3 or more payments missed in a row. The owner
                      decides whether to end {inDefault.length === 1 ? "it" : "them"}.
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
              {lapsed.map((r) => (
                <li key={r.id} className="flex items-start gap-3 py-3 text-[0.875rem]">
                  <span className="mt-1.5 size-2 shrink-0 rounded-full bg-cherry" aria-hidden />
                  <div>
                    <p className="font-medium text-ink">
                      <Link href={`/contracts/${r.id}`} className="underline-offset-4 hover:underline">
                        Reservation on Lot {r.lot} lapsed
                      </Link>
                    </p>
                    <p className="text-[0.8125rem] text-grey">
                      {r.buyer} · held until {formatShortDate(r.until)}. Extend it or cancel it.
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

function Figure({
  label,
  value,
  alert,
  children,
}: {
  label: string;
  value: string;
  alert?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0 border-border/80 p-4 max-lg:nth-[-n+2]:border-b max-lg:nth-[odd]:border-r sm:p-6 lg:not-last:border-r">
      <p className="font-mono text-[0.625rem] tracking-[0.16em] text-grey uppercase sm:text-[0.6875rem]">{label}</p>
      <p
        className={cn(
          "mt-2 text-[1.1875rem] leading-none font-semibold tracking-[-0.02em] tabular-nums sm:mt-3 sm:text-[1.625rem]",
          alert ? "text-cherry" : "text-ink",
        )}
      >
        {value}
      </p>
      <p className={cn("mt-2 text-[0.75rem] sm:text-[0.8125rem]", alert ? "text-cherry" : "text-grey")}>{children}</p>
    </div>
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
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Skeleton className="h-[22rem] rounded-lg" />
        <Skeleton className="h-[22rem] rounded-lg" />
      </div>
      <Skeleton className="h-[8.125rem] rounded-lg" />
    </div>
  );
}
