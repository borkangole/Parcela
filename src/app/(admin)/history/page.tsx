// History: every change anyone made in Parcela, newest first. Who, what, when, and the record.
// Read-only: entries are written by the actions themselves and are never edited or removed.
import { ArrowUpRight, ChevronLeft, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { PageTitle } from "@/components/app/page-header";
import { PeopleSkeleton } from "@/components/people/people-skeleton";
import { describeAuditEvent } from "@/lib/audit-text";
import { addDays, dateToDay, formatDay, formatDayWithYear, todayInManila } from "@/lib/dates";
import { TIME_ZONE } from "@/lib/format";
import { HISTORY_PAGE_SIZE, historyHref, readHistoryFilters } from "@/lib/history";
import { getHistory, type HistoryRow } from "@/lib/queries/history";
import { requirePermission } from "@/lib/session";
import { cn } from "@/lib/utils";
import { HistoryFilterBar } from "./history-filters";

export const metadata: Metadata = { title: "History | Parcela" };

export default function HistoryPage({ searchParams }: PageProps<"/history">) {
  return (
    <Suspense fallback={<PeopleSkeleton />}>
      <History searchParams={searchParams} />
    </Suspense>
  );
}

async function History({ searchParams }: Pick<PageProps<"/history">, "searchParams">) {
  await connection();
  await requirePermission({ settings: ["manage"] });
  const filters = readHistoryFilters(await searchParams);
  const { rows, total, counts, people } = await getHistory(filters);
  const today = todayInManila();
  const narrowed = Boolean(filters.kind || filters.who || filters.from || filters.to || filters.q);

  const first = (filters.page - 1) * HISTORY_PAGE_SIZE + 1;
  const last = first + rows.length - 1;
  const pages = Math.max(1, Math.ceil(total / HISTORY_PAGE_SIZE));

  return (
    <div className="dash-enter">
      <PageTitle eyebrow="Overview" title="History">
        Every change made in Parcela, newest first: who made it, when, and to which record. Entries can&apos;t be edited or
        removed.
      </PageTitle>

      <section className="min-w-0 rounded-lg border border-border/80 bg-card">
        <HistoryFilterBar filters={filters} counts={counts} people={people} today={today} />

        {rows.length === 0 ? (
          <div className="px-6 py-16 text-center text-[0.875rem] text-grey">
            {narrowed ? (
              <>
                Nothing matches these filters.{" "}
                <Link href="/history" className="text-ink underline-offset-4 hover:underline">
                  Show everything
                </Link>
              </>
            ) : filters.page > 1 ? (
              <>
                There are no older changes.{" "}
                <Link href="/history" className="text-ink underline-offset-4 hover:underline">
                  Back to the newest
                </Link>
              </>
            ) : (
              "Nothing has changed yet. Reserving a lot, recording a payment or editing a record will show up here."
            )}
          </div>
        ) : (
          <>
            {byDay(rows).map(([day, entries]) => (
              <section key={day} aria-label={dayLabel(day, today)}>
                <h2 className="flex items-baseline justify-between border-b border-border/60 bg-muted/40 px-6 py-2 font-mono text-[0.6875rem] tracking-[0.14em] text-grey uppercase">
                  <span>{dayLabel(day, today)}</span>
                  <span className="tabular-nums">
                    {entries.length} {entries.length === 1 ? "change" : "changes"}
                  </span>
                </h2>
                <ol>
                  {entries.map((e) => (
                    <Entry key={e.id} e={e} />
                  ))}
                </ol>
              </section>
            ))}

            <nav
              aria-label="Pages"
              className="flex flex-col gap-3 px-6 py-4 text-[0.8125rem] text-grey sm:flex-row sm:items-center sm:justify-between"
            >
              <p className="tabular-nums">
                {first === 1 && last === total ? (
                  <>
                    {total} {total === 1 ? "change" : "changes"}
                  </>
                ) : (
                  <>
                    {first}–{last} of {total} changes
                  </>
                )}
              </p>
              {pages > 1 ? (
                <div className="flex items-center gap-2">
                  <PageLink href={filters.page > 1 ? historyHref({ ...filters, page: filters.page - 1 }) : null}>
                    <ChevronLeft className="size-4" aria-hidden />
                    Newer
                  </PageLink>
                  <span className="px-1 tabular-nums">
                    Page {filters.page} of {pages}
                  </span>
                  <PageLink href={filters.page < pages ? historyHref({ ...filters, page: filters.page + 1 }) : null}>
                    Older
                    <ChevronRight className="size-4" aria-hidden />
                  </PageLink>
                </div>
              ) : null}
            </nav>
          </>
        )}
      </section>
    </div>
  );
}

/** Changes that undo or end something get the cherry mark, so they stand out when scanning. */
const SERIOUS = /\.(voided|cancelled|deactivated|payout_undone|contract_cancelled|password_reset|signed_out)$/;

function Entry({ e }: { e: HistoryRow }) {
  const serious = SERIOUS.test(e.action);
  return (
    <li className="grid grid-cols-1 gap-x-6 gap-y-2 border-b border-border/60 px-6 py-3.5 last:border-b-0 md:grid-cols-[4.5rem_minmax(0,1fr)_minmax(0,15rem)]">
      <time dateTime={e.at} className="pt-px text-[0.8125rem] text-grey tabular-nums">
        {timeOf(e.at)}
      </time>

      <div className="min-w-0">
        <p className="text-[0.875rem] text-pretty text-ink">
          {serious ? <span aria-hidden className="mr-2 inline-block size-1.5 -translate-y-px rounded-full bg-cherry align-middle" /> : null}
          {describeAuditEvent(e)}
        </p>
        <p className="mt-0.5 text-[0.8125rem] text-grey">
          {e.actor ?? "The system"}
          {e.actorRole === "agent" ? " · agent" : null}
        </p>
      </div>

      <div className="min-w-0 md:text-right">
        {e.record ? (
          <>
            <p className="font-mono text-[0.625rem] tracking-[0.14em] text-grey uppercase">{e.record.kind}</p>
            {e.record.href ? (
              <Link
                href={e.record.href}
                className="group inline-flex max-w-full items-center gap-1 text-[0.8125rem] font-medium text-ink underline-offset-4 hover:underline"
              >
                <span className="truncate">{e.record.label}</span>
                <ArrowUpRight className="size-3.5 shrink-0 text-grey transition-colors group-hover:text-ink" aria-hidden />
              </Link>
            ) : (
              <p className="truncate text-[0.8125rem] font-medium text-ink">{e.record.label}</p>
            )}
            {e.record.detail ? <p className="truncate text-[0.75rem] text-grey">{e.record.detail}</p> : null}
          </>
        ) : (
          <p className="text-[0.8125rem] text-grey">Record no longer exists</p>
        )}
      </div>
    </li>
  );
}

function PageLink({ href, children }: { href: string | null; children: React.ReactNode }) {
  const look = "inline-flex h-8 items-center gap-1 rounded-md border px-2.5 text-[0.8125rem] transition-colors";
  if (!href) {
    return (
      <span aria-disabled className={cn(look, "border-border/60 text-silver")}>
        {children}
      </span>
    );
  }
  return (
    <Link href={href} scroll={false} className={cn(look, "border-border/80 text-ink hover:border-silver hover:bg-muted/50")}>
      {children}
    </Link>
  );
}

/** Entries grouped by their day in Manila, keeping the newest-first order. */
function byDay(rows: HistoryRow[]): [string, HistoryRow[]][] {
  const groups = new Map<string, HistoryRow[]>();
  for (const r of rows) {
    const day = dateToDay(new Date(r.at));
    groups.set(day, [...(groups.get(day) ?? []), r]);
  }
  return [...groups];
}

function dayLabel(day: string, today: string): string {
  if (day === today) return `Today · ${formatDay(day)}`;
  if (day === addDays(today, -1)) return `Yesterday · ${formatDay(day)}`;
  return day.slice(0, 4) === today.slice(0, 4) ? formatDay(day) : formatDayWithYear(day);
}

/** "10:42 AM", in Manila. */
function timeOf(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit", timeZone: TIME_ZONE });
}
