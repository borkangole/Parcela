// Users: every login account, admins and agents. Agents' logins are made on the Agents page;
// admins are added here.
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { PageTitle } from "@/components/app/page-header";
import { PeopleSkeleton } from "@/components/people/people-skeleton";
import { getAuditEvents, getUsers } from "@/lib/queries/people";
import { requirePermission } from "@/lib/session";
import { UsersWorkspace } from "./users-workspace";

export const metadata: Metadata = { title: "Users | Parcela" };

export default function UsersPage() {
  return (
    <Suspense fallback={<PeopleSkeleton />}>
      <Users />
    </Suspense>
  );
}

async function Users() {
  await connection();
  const me = await requirePermission({ user: ["list"] });
  const users = await getUsers();
  const events = await getAuditEvents(
    "user",
    users.map((u) => u.id),
  );
  const active = users.filter((u) => !u.banned);
  const admins = active.filter((u) => u.role === "admin").length;

  return (
    <div className="dash-enter">
      <PageTitle eyebrow="People" title="Users">
        {active.length} can sign in · {admins} {admins === 1 ? "admin" : "admins"}, {active.length - admins}{" "}
        {active.length - admins === 1 ? "agent" : "agents"}
      </PageTitle>
      <UsersWorkspace users={users} events={events} meId={me.id} />
    </div>
  );
}
