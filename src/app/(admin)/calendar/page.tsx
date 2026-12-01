// The office calendar: a month of site visits, signings and meetings, with every payment
// due, reservation ending, follow-up and commission on the same page.
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { PageTitle } from "@/components/app/page-header";
import { PeopleSkeleton } from "@/components/people/people-skeleton";
import { monthGrid, readMonth } from "@/lib/calendar";
import { todayInManila } from "@/lib/dates";
import { can } from "@/lib/permissions";
import { getCalendarItems, getInquiryChoices } from "@/lib/queries/calendar";
import { getActiveAgents, getLotOptions } from "@/lib/queries/inquiries";
import { requirePermission } from "@/lib/session";
import { getShownProjectIds } from "@/lib/project";
import { CalendarWorkspace } from "./calendar-workspace";

export const metadata: Metadata = { title: "Calendar | Parcela" };

export default function CalendarPage({ searchParams }: PageProps<"/calendar">) {
  return (
    <Suspense fallback={<PeopleSkeleton />}>
      <Calendar searchParams={searchParams} />
    </Suspense>
  );
}

async function Calendar({ searchParams }: Pick<PageProps<"/calendar">, "searchParams">) {
  await connection();
  const user = await requirePermission({ event: ["view"], agent: ["manage"] });
  const params = await searchParams;
  const today = todayInManila();
  const month = readMonth(params.month, today);
  const weeks = monthGrid(month);
  const from = weeks[0][0];
  const to = weeks[weeks.length - 1][6];

  const projectIds = await getShownProjectIds();
  const [items, agents, inquiries, lots, upcoming] = await Promise.all([
    getCalendarItems({ from, to, today, projectIds }),
    getActiveAgents(),
    getInquiryChoices(),
    getLotOptions(),
    getCalendarItems({ from: today, to: today, today, projectIds }),
  ]);
  const visits = upcoming.filter((i) => i.layer === "EVENT" && !i.event?.cancelled).length;
  const due = upcoming.length - visits;

  return (
    <div className="dash-enter">
      <PageTitle eyebrow="Overview" title="Calendar">
        Today: {visits === 0 ? "no events" : `${visits} ${visits === 1 ? "event" : "events"}`}
        {due ? `, and ${due} ${due === 1 ? "date" : "dates"} from payments and follow-ups` : ""}.
      </PageTitle>
      <CalendarWorkspace
        month={month}
        weeks={weeks}
        items={items}
        today={today}
        agents={agents.map((a) => ({ id: a.id, label: a.name }))}
        inquiries={inquiries}
        lots={lots.map((l) => ({ id: l.id, label: `${l.project} · ${l.code}` }))}
        canManage={can(user.role, { event: ["manage"] })}
      />
    </div>
  );
}
