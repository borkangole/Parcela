// Agents: the people who sell. Their details, commission rate, login, and what they've done.
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { PageTitle } from "@/components/app/page-header";
import { PeopleSkeleton } from "@/components/people/people-skeleton";
import { getProjects } from "@/lib/project";
import { getAgents, getAuditEvents } from "@/lib/queries/people";
import { requirePermission } from "@/lib/session";
import { AgentsWorkspace } from "./agents-workspace";

export const metadata: Metadata = { title: "Agents | Parcela" };

export default function AgentsPage() {
  return (
    <Suspense fallback={<PeopleSkeleton />}>
      <Agents />
    </Suspense>
  );
}

async function Agents() {
  await connection();
  await requirePermission({ agent: ["manage"] });
  const [agents, projects] = await Promise.all([getAgents(), getProjects()]);
  const events = await getAuditEvents(
    "agent",
    agents.map((a) => a.id),
  );

  const active = agents.filter((a) => a.active);
  const withLogin = active.filter((a) => a.login === "ACTIVE").length;

  return (
    <div className="dash-enter">
      <PageTitle eyebrow="People" title="Agents">
        {agents.length === 0
          ? "No agents yet."
          : `${active.length} active ${active.length === 1 ? "agent" : "agents"}, ${
              active.filter((a) => a.role === "LEAD").length
            } of them leads · ${withLogin} can sign in`}
      </PageTitle>
      <AgentsWorkspace
        agents={agents}
        events={events}
        // A subdivision not open to agents yet says so, here and on the "Works in" boxes.
        projects={projects.map((p) => ({ id: p.id, name: p.openToAgents ? p.name : `${p.name} (office only for now)` }))}
      />
    </div>
  );
}
