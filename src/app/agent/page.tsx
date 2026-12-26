// The agent's home on their phone: who to follow up with today, and the rest of their
// inquiries. Admins can open it too, to see what agents see.
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { todayInManila } from "@/lib/dates";
import { can } from "@/lib/permissions";
import { getAgentForUser, getInquiries, getLotOptions } from "@/lib/queries/inquiries";
import { matchesLotCode } from "@/data/projects";
import { getAllowedProjects } from "@/lib/project";
import { getCommissions } from "@/lib/queries/commissions";
import { getEndingReservations } from "@/lib/queries/dashboard";
import { getMyReports } from "@/lib/queries/reservations";
import { getContractDefaults } from "@/lib/queries/settings";
import { isOpen } from "@/lib/inquiries";
import { getAuditEvents } from "@/lib/queries/people";
import { requirePermission } from "@/lib/session";
import { MyCommissions } from "./my-commissions";
import { MyInquiries } from "./my-inquiries";
import { MyReservations } from "./my-reservations";
import { ReportReservation } from "./report-reservation";

export const metadata: Metadata = { title: "My inquiries | Parcela" };

export default function AgentHome({ searchParams }: PageProps<"/agent">) {
  return (
    <Suspense fallback={<HomeSkeleton />}>
      <Home searchParams={searchParams} />
    </Suspense>
  );
}

async function Home({ searchParams }: Pick<PageProps<"/agent">, "searchParams">) {
  await connection();
  const user = await requirePermission({ inquiry: ["view"] });
  const isAdmin = can(user.role, { agent: ["manage"] });
  const firstName = user.name.split(" ")[0];

  if (isAdmin) {
    return (
      <div className="space-y-4">
        <p className="rounded-md border border-dashed border-silver px-4 py-3 text-[0.8125rem] text-grey">
          You&apos;re previewing the agents&apos; phone view. Each agent sees only their own inquiries here.{" "}
          <Link href="/inquiries" className="font-medium text-ink underline-offset-4 hover:underline">
            See everyone&apos;s inquiries
          </Link>{" "}
          or{" "}
          <Link href="/agent/lots" className="font-medium text-ink underline-offset-4 hover:underline">
            the lots agents see
          </Link>
          .
        </p>
      </div>
    );
  }

  const me = await getAgentForUser(user.id);
  if (!me || !me.active) {
    return (
      <div className="space-y-2">
        <h1 className="text-[1.5rem] font-semibold tracking-[-0.02em] text-ink">Hi, {firstName}</h1>
        <p className="text-[0.875rem] text-grey">
          Your login isn&apos;t linked to an active agent yet, so you can&apos;t log inquiries. Ask an admin to check
          your details on the Agents page. You can still see the available lots.
        </p>
      </div>
    );
  }

  const today = todayInManila();
  const allowed = await getAllowedProjects();
  const [rows, lots, params, commissions, ending, reports, fees] = await Promise.all([
    getInquiries(me.id),
    getLotOptions(allowed),
    searchParams,
    getCommissions({ agentId: me.id }),
    getEndingReservations(today, { agentId: me.id }),
    getMyReports(me.id),
    Promise.all(allowed.map(async (p) => [p.slug, (await getContractDefaults(p.id)).reservationFee] as const)),
  ]);
  const events = await getAuditEvents(
    "inquiry",
    rows.map((r) => r.id),
  );
  // Started from the Lots tab: "/agent?lot=E" opens a new inquiry for that lot.
  const requested = typeof params.lot === "string" ? params.lot : null;
  const startLot = requested ? lots.find((l) => matchesLotCode(l.code, requested)) : undefined;
  // "/agent?reserveLot=E" (a lot tapped on the map) opens a reservation report for that lot.
  const reserveCode = typeof params.reserveLot === "string" ? params.reserveLot : null;
  const reserveLot = reserveCode ? lots.find((l) => matchesLotCode(l.code, reserveCode)) : undefined;
  // Where agents may report reservations. Elsewhere they bring leads and the office reserves.
  const reportSites = new Set(allowed.filter((p) => p.agentsReport).map((p) => p.slug));
  const reportLots = lots.filter((l) => reportSites.has(l.site));

  return (
    <div className="space-y-6">
      <MyInquiries
        // A new ?reserve= (from an inquiry) starts both fresh: the inquiry closes, the report opens.
        key={typeof params.reserve === "string" ? params.reserve : (reserveCode ?? "home")}
        firstName={firstName}
        inquiries={rows}
        events={events}
        lots={lots}
        today={today}
        startLotId={startLot?.status === "AVAILABLE" ? startLot.id : undefined}
        startOpenId={typeof params.open === "string" && rows.some((r) => r.id === params.open) ? params.open : undefined}
        reminders={<MyReservations rows={ending} agentFirstName={firstName} />}
        report={
          reportSites.size ? (
          <ReportReservation
            lots={reportLots}
            inquiries={rows
              .filter((r) => isOpen(r.status))
              .map((r) => ({ id: r.id, clientName: r.clientName, phone: r.phone, lotId: r.lotId }))}
            reports={reports}
            feeBySite={Object.fromEntries(fees)}
            startInquiryId={typeof params.reserve === "string" ? params.reserve : undefined}
            startLotId={reserveLot?.status === "AVAILABLE" && reportSites.has(reserveLot.site) ? reserveLot.id : undefined}
          />
          ) : null
        }
      />
      <MyCommissions rows={commissions} />
    </div>
  );
}

function HomeSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-3 w-20" />
      <Skeleton className="h-8 w-52" />
      <Skeleton className="h-12 w-full rounded-lg" />
      {Array.from({ length: 3 }).map((_, i) => (
        <Skeleton key={i} className="h-20 w-full rounded-lg" />
      ))}
    </div>
  );
}
