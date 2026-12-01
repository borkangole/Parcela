// Settings: each subdivision's standard terms and details, the commission rule, and your account.
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { PageTitle } from "@/components/app/page-header";
import { PeopleSkeleton } from "@/components/people/people-skeleton";
import { todayInManila } from "@/lib/dates";
import { ROLE_LABELS, type RoleName } from "@/lib/permissions";
import { getProjects } from "@/lib/project";
import { getCommissionRule } from "@/lib/queries/commissions";
import { getProjectSettings } from "@/lib/queries/settings";
import { requirePermission } from "@/lib/session";
import { SettingsWorkspace } from "./settings-workspace";

export const metadata: Metadata = { title: "Settings | Parcela" };

export default function SettingsPage() {
  return (
    <Suspense fallback={<PeopleSkeleton />}>
      <Settings />
    </Suspense>
  );
}

async function Settings() {
  await connection();
  const user = await requirePermission({ settings: ["manage"] });
  const list = await getProjects();
  const [projects, rule] = await Promise.all([
    Promise.all(list.map((p) => getProjectSettings(p.id))),
    getCommissionRule(),
  ]);

  return (
    <div className="dash-enter">
      <PageTitle eyebrow="System" title="Settings">
        {list.length
          ? "Each subdivision's standard terms and details, the company's commission, and your own account."
          : "Your own account."}
      </PageTitle>
      <SettingsWorkspace
        projects={projects.filter((p) => p !== null)}
        rule={rule}
        today={todayInManila()}
        me={{
          name: user.name,
          email: user.email,
          role: ROLE_LABELS[(user.role as RoleName) ?? "agent"] ?? user.role ?? "",
        }}
      />
    </div>
  );
}
