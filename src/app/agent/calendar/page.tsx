// The agent's calendar on their phone: anything overdue, then the next 30 days. Only their
// own follow-ups, site visits, buyers' payments and commissions, plus events for everyone.
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { addDays, todayInManila } from "@/lib/dates";
import { can } from "@/lib/permissions";
import { getCalendarItems, getInquiryChoices } from "@/lib/queries/calendar";
import { getAgentForUser, getLotOptions } from "@/lib/queries/inquiries";
import { requirePermission } from "@/lib/session";
import { getAllowedProjects, getShownProjectIds } from "@/lib/project";
import { AgentCalendar } from "./agent-calendar";

export const metadata: Metadata = { title: "My calendar | Parcela" };

export default function AgentCalendarPage() {
  return (
    <Suspense fallback={<CalendarSkeleton />}>
      <Calendar />
    </Suspense>
  );
}

async function Calendar() {
  await connection();
  const user = await requirePermission({ event: ["view"] });

  if (can(user.role, { agent: ["manage"] })) {
    return (
      <p className="rounded-md border border-dashed border-silver px-4 py-3 text-[0.8125rem] text-grey">
        You&apos;re previewing the agents&apos; phone view. Each agent sees only their own dates here.{" "}
        <Link href="/calendar" className="font-medium text-ink underline-offset-4 hover:underline">
          Open the office calendar
        </Link>
        .
      </p>
    );
  }

  const me = await getAgentForUser(user.id);
  if (!me || !me.active) {
    return (
      <p className="text-[0.875rem] text-grey">
        Your login isn&apos;t linked to an active agent yet. Ask an admin to check your details on the Agents page.
      </p>
    );
  }

  const today = todayInManila();
  const [items, inquiries, lots] = await Promise.all([
    getCalendarItems({
      from: addDays(today, -90),
      to: addDays(today, 30),
      today,
      agentId: me.id,
      userId: user.id,
      forAgentApp: true,
      projectIds: await getShownProjectIds(),
    }),
    getInquiryChoices(me.id),
    getAllowedProjects().then(getLotOptions),
  ]);

  return (
    <AgentCalendar
      items={items}
      today={today}
      userId={user.id}
      inquiries={inquiries}
      lots={lots.map((l) => ({ id: l.id, label: `${l.project} · ${l.code}` }))}
    />
  );
}

function CalendarSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-3 w-24" />
      <Skeleton className="h-8 w-48" />
      {Array.from({ length: 3 }).map((_, i) => (
        <Skeleton key={i} className="h-28 w-full rounded-lg" />
      ))}
    </div>
  );
}
