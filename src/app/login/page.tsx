import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ParcelaLogo } from "@/components/brand/logo";
import { getSession } from "@/lib/session";
import { LoginForm } from "./login-form";
import { LogoIntro } from "./logo-intro";
import { SiteShowcase } from "./site-plan";

/** Someone with a real, current session doesn't need to sign in: send them into the app. */
async function LeaveIfSignedIn() {
  const session = await getSession();
  if (session) redirect("/");
  return null;
}

export const metadata: Metadata = { title: "Sign in | Parcela" };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    // easy-login: bigger type on a phone, where agents sign in (globals.css, "Easy to read").
    <main className="easy-login grid min-h-dvh bg-white lg:grid-cols-[1.1fr_1fr]">
      <Suspense>
        <LeaveIfSignedIn />
      </Suspense>
      <LogoIntro />

      {/* Left: the subdivisions' plans, one after another (large screens only) */}
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-ink p-12 text-white lg:flex xl:p-16">
        {/* No entrance animation here: the intro's logo lands on this one. */}
        <div>
          <ParcelaLogo className="text-[0.9375rem] text-white" markClassName="size-9" introTarget />
        </div>

        <div className="w-full max-w-[37.5rem] 2xl:max-w-[48.75rem]">
          <SiteShowcase />
        </div>

        <p className="login-enter text-[0.8125rem] text-grey" style={{ animationDelay: "400ms" }}>
          AAAC Corporation <span className="text-ink-3">/</span> Lot sales and accounts
        </p>
      </aside>

      {/* Right: the form */}
      <section className="flex flex-col px-6 py-8 sm:px-12 lg:py-12">
        <div className="lg:hidden">
          <ParcelaLogo className="text-[0.8125rem] text-ink" markClassName="size-8" introTarget />
        </div>

        <div className="login-enter mx-auto flex w-full max-w-[25rem] flex-1 flex-col pt-14 pb-12 lg:justify-center lg:pt-12" style={{ animationDelay: "80ms" }}>
          <Suspense fallback={<div className="h-[28.75rem]" />}>
            <LoginFormWithNext searchParams={searchParams} />
          </Suspense>
        </div>

        <p className="mx-auto w-full max-w-[25rem] text-[0.75rem] text-grey">
          Secure access for AAAC Corporation admins and agents.
        </p>
      </section>
    </main>
  );
}

async function LoginFormWithNext({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const { next } = await searchParams;
  return <LoginForm next={typeof next === "string" ? next : undefined} />;
}
