// The agent's own account on their phone: who they're signed in as, and changing their password.
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { ChangePasswordForm } from "@/components/account/change-password-form";
import { Skeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "My account | Parcela" };

export default function AgentAccount() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full rounded-lg" />}>
      <Account />
    </Suspense>
  );
}

async function Account() {
  await connection();
  const user = await requireUser();
  return (
    <div className="space-y-6">
      <div>
        <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase">My account</p>
        <h1 className="mt-2 text-[1.5rem] font-semibold tracking-[-0.02em] text-ink">{user.name}</h1>
        <p className="mt-1 text-[0.875rem] text-grey">{user.email}</p>
      </div>

      <section aria-labelledby="pw-title" className="rounded-lg border border-border/80 bg-card p-4">
        <h2 id="pw-title" className="mb-4 text-[0.9375rem] font-semibold text-ink">
          Change password
        </h2>
        <ChangePasswordForm />
      </section>

      <p className="text-[0.8125rem] text-grey">
        Forgot your password? Ask an admin to set a new one for you on the Agents page.
      </p>
    </div>
  );
}
