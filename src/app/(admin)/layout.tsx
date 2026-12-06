// The admin area: sidebar + top bar around every page in this folder.
// Admins only. Agents are sent to their own phone view at /agent.
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AdminTabs } from "@/components/app/admin-tabs";
import { AppSidebar } from "@/components/app/app-sidebar";
import { TopBar } from "@/components/app/page-header";
import { UserMenu } from "@/components/app/user-menu";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { can, ROLE_LABELS, type RoleName } from "@/lib/permissions";
import { getShownProjectIds } from "@/lib/project";
import { getWaitingPayments } from "@/lib/queries/contracts";
import { requireUser } from "@/lib/session";

export default function AdminLayout({ children }: LayoutProps<"/">) {
  return (
    <SidebarProvider>
      <AppSidebar
        userMenu={
          <Suspense fallback={<div className="h-12" />}>
            <SignedInUser />
          </Suspense>
        }
      />
      <SidebarInset className="min-w-0 bg-background">
        <TopBar />
        {/* On a phone the tabs sit over the bottom of the page, so leave room for them */}
        <div className="mx-auto w-full max-w-[80rem] flex-1 px-4 pt-6 pb-28 sm:px-8 sm:pt-10 md:pb-10 print:p-0">
          <Suspense fallback={null}>
            <AdminOnly>{children}</AdminOnly>
          </Suspense>
        </div>
        {/* Streams in with the page: it reads the address, which is only known per request */}
        <Suspense fallback={null}>
          <Tabs />
        </Suspense>
      </SidebarInset>
    </SidebarProvider>
  );
}

async function SignedInUser() {
  const user = await requireUser();
  return (
    <UserMenu
      user={{ name: user.name, email: user.email, roleLabel: ROLE_LABELS[user.role as RoleName] ?? "User" }}
    />
  );
}

/** The phone tabs, with how many payments are waiting for someone to verify them. */
async function Tabs() {
  const user = await requireUser();
  if (!can(user.role, { payment: ["verify"] })) return <AdminTabs />;
  const { count } = await getWaitingPayments(await getShownProjectIds());
  return <AdminTabs waiting={count} />;
}

async function AdminOnly({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  if (!can(user.role, { lot: ["manage"] })) redirect("/agent");
  return children;
}
