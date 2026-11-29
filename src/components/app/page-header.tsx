"use client";

// The bar across the top of every admin page: sidebar toggle + where you are.
import { usePathname } from "next/navigation";
import { type ReactNode, Suspense } from "react";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { findNav } from "./nav";

export function TopBar({ actions }: { actions?: ReactNode }) {
  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-3 border-b border-border/70 bg-background/90 px-4 backdrop-blur sm:px-6 print:hidden">
      <SidebarTrigger className="-ml-1 size-9 text-grey hover:text-ink" />
      <span aria-hidden className="h-4 w-px bg-border" />
      <nav aria-label="Breadcrumb" className="min-w-0 text-[0.8125rem]">
        {/* The address is only known per request, so the breadcrumb streams in. */}
        <Suspense fallback={null}>
          <Breadcrumb />
        </Suspense>
      </nav>
      {actions ? <div className="ml-auto flex items-center gap-2">{actions}</div> : null}
    </header>
  );
}

function Breadcrumb() {
  const here = findNav(usePathname());
  return (
    <>
      {here ? (
        <ol className="flex items-center gap-2">
          <li className="text-grey">{here.section}</li>
          <li aria-hidden className="text-silver">
            /
          </li>
          <li className="truncate font-medium text-ink" aria-current="page">
            {here.item.title}
          </li>
        </ol>
      ) : null}
    </>
  );
}

/** Page title block: an eyebrow, the title, and an optional line under it. */
export function PageTitle({ eyebrow, title, children }: { eyebrow?: string; title: string; children?: ReactNode }) {
  return (
    <div className="mb-8">
      {eyebrow ? <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase">{eyebrow}</p> : null}
      <h1 className="mt-2 text-[1.75rem] leading-tight font-semibold tracking-[-0.02em] text-balance text-ink">
        {title}
      </h1>
      {children ? <div className="mt-2 text-[0.875rem] text-grey">{children}</div> : null}
    </div>
  );
}
