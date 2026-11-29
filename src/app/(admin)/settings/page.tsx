// Settings: the standard contract terms, the commission rule, the project, and your account.
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { PageTitle } from "@/components/app/page-header";
import { PeopleSkeleton } from "@/components/people/people-skeleton";
import { todayInManila } from "@/lib/dates";
import { ROLE_LABELS, type RoleName } from "@/lib/permissions";
import { getCurrentProject } from "@/lib/project";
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
  const current = await getCurrentProject();
  const [project, rule] = await Promise.all([getProjectSettings(current?.id), getCommissionRule()]);

  return (
    <div className="dash-enter">
      <PageTitle eyebrow="System" title="Settings">
        {current ? `${current.name}'s standard terms and details, the company's commission, and your own account.` : "Your own account."}
      </PageTitle>
      <SettingsWorkspace
        project={project}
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
