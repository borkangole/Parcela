// The agent's own account on their phone: who they're signed in as, the subdivisions the
// office assigned them to (they can't change these), and changing their password.
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { ChangePasswordForm } from "@/components/account/change-password-form";
import { EmailSwitch } from "@/components/account/email-switch";
import { SignOutButton } from "@/components/sign-out-button";
import { Skeleton } from "@/components/ui/skeleton";
import { getMyEmails, getAllowedProjects } from "@/lib/project";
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
  const [sites, emails] = await Promise.all([getAllowedProjects(), getMyEmails()]);
  return (
    <div className="space-y-6">
      <div>
        <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase">My account</p>
        <h1 className="mt-2 text-[1.5rem] font-semibold tracking-[-0.02em] text-ink">{user.name}</h1>
        <p className="mt-1 text-[0.875rem] text-grey">{user.email}</p>
      </div>

      <section aria-labelledby="sites-title" className="rounded-lg border border-border/80 bg-card p-4">
        <h2 id="sites-title" className="mb-1 text-[0.9375rem] font-semibold text-ink">
          Where you sell
        </h2>
        <p className="text-[0.875rem] text-ink">
          {sites.length ? sites.map((s) => s.name).join(" · ") : "No subdivision yet"}
        </p>
        <p className="mt-1 text-[0.8125rem] text-grey">The office sets this. Ask them if it should change.</p>
      </section>

      <section aria-labelledby="email-title" className="rounded-lg border border-border/80 bg-card p-4">
        <h2 id="email-title" className="mb-2 text-[0.9375rem] font-semibold text-ink">
          Emails
        </h2>
        <EmailSwitch
          on={emails}
          what="At 7 AM, what's due for your clients today: payments coming up or missed, reservations ending, follow-ups. And when the office answers a reservation you reported."
        />
      </section>

      <section aria-labelledby="pw-title" className="rounded-lg border border-border/80 bg-card p-4">
        <h2 id="pw-title" className="mb-4 text-[0.9375rem] font-semibold text-ink">
          Change password
        </h2>
        <ChangePasswordForm />
      </section>

      <p className="text-[0.8125rem] text-grey">
        Forgot your password? Ask an admin to set a new one for you on the Agents page.
      </p>

      <section aria-labelledby="out-title" className="rounded-lg border border-border/80 bg-card p-4">
        <h2 id="out-title" className="mb-1 text-[0.9375rem] font-semibold text-ink">
          Sign out
        </h2>
        <p className="mb-4 text-[0.875rem] text-grey">
          You stay signed in on this phone, so you don&apos;t need your password each time. Sign out only on a
          phone that isn&apos;t yours.
        </p>
        <SignOutButton />
      </section>
    </div>
  );
}
