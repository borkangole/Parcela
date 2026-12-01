// Reports: sales, collections, receivables, inventory and commissions, for a period,
// to read here, print, or download as CSV for the accountant.
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { PageTitle } from "@/components/app/page-header";
import { PeopleSkeleton } from "@/components/people/people-skeleton";
import { formatDateTime } from "@/lib/format";
import { formatDayWithYear, todayInManila } from "@/lib/dates";
import { getShownProjects } from "@/lib/project";
import { buildReport, describePeriod } from "@/lib/queries/reports";
import { REPORTS, type ReportId, readPeriod } from "@/lib/reports";
import { requirePermission } from "@/lib/session";
import { cn } from "@/lib/utils";
import { PeriodPicker, PrintButton, ReportBody } from "./report-view";

export const metadata: Metadata = { title: "Reports | Parcela" };

export default function ReportsPage({ searchParams }: PageProps<"/reports">) {
  return (
    <Suspense fallback={<PeopleSkeleton />}>
      <Reports searchParams={searchParams} />
    </Suspense>
  );
}

async function Reports({ searchParams }: Pick<PageProps<"/reports">, "searchParams">) {
  await connection();
  const user = await requirePermission({ report: ["view"], agent: ["manage"] });
  const params = await searchParams;
  const today = todayInManila();
  const kind = REPORTS.find((r) => r.id === params.r) ?? REPORTS[0];
  const period = readPeriod(params, today);
  const projects = await getShownProjects();
  if (!projects.length) {
    return (
      <PageTitle eyebrow="Overview" title="Reports">
        The database has no project. Run <code className="text-ink">npm run db:seed</code> first.
      </PageTitle>
    );
  }
  const report = await buildReport(kind.id as ReportId, period, today, projects);

  // The period stays the same when switching between reports.
  const periodQuery =
    period.preset === "custom" ? `&from=${period.from}&to=${period.to}` : period.preset === "this-month" ? "" : `&period=${period.preset}`;

  return (
    <div className="dash-enter">
      <div className="print:hidden">
        <PageTitle eyebrow="Overview" title="Reports">
          For the owner and the accountant. Print one, or download any table as a CSV file for Excel.
        </PageTitle>
      </div>

      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between print:hidden">
        <nav aria-label="Reports" className="flex flex-wrap gap-1.5">
          {REPORTS.map((r) => (
            <Link
              key={r.id}
              href={`/reports?r=${r.id}${periodQuery}`}
              aria-current={r.id === kind.id ? "page" : undefined}
              className={cn(
                "flex h-8 items-center rounded-md border px-3 text-[0.8125rem] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                r.id === kind.id ? "border-ink bg-ink text-white" : "border-border/80 text-ink hover:border-silver hover:bg-muted/50",
              )}
            >
              {r.label}
            </Link>
          ))}
        </nav>
        <div className="flex flex-wrap items-center gap-2">
          {kind.period ? <PeriodPicker report={kind.id} period={period} today={today} /> : null}
          <PrintButton />
        </div>
      </div>

      <header className="mb-6">
        <p className="hidden font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase print:block">
          {projects.map((p) => p.name).join(" and ")} · AAAC Corporation
        </p>
        <h2 className="text-[1.375rem] font-semibold tracking-[-0.01em] text-ink">
          {report.title}
          <span className="font-normal text-grey">
            {" "}
            · {kind.period ? describePeriod(period) : `as of ${formatDayWithYear(today)}`}
          </span>
        </h2>
        <p className="mt-1 text-[0.8125rem] text-grey">{report.summary}</p>
        <p className="mt-1 hidden text-[0.75rem] text-grey print:block">
          Printed {formatDateTime(new Date())} by {user.name}
        </p>
      </header>

      <ReportBody report={report} fileStem={!kind.period ? today : period.preset === "all" ? "all-time" : `${period.from}-to-${period.to}`} />
    </div>
  );
}
