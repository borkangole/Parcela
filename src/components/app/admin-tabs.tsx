"use client";

// The tabs at the bottom of an admin's phone: the four places an owner checks from out of
// town, and "More" for everything else in the sidebar. Hidden from tablet width up, where
// the sidebar is always there.
import { FileSignature, LandPlot, LayoutGrid, Menu, Wallet } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSidebar } from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/dashboard", label: "Home", icon: LayoutGrid },
  { href: "/lots", label: "Lots", icon: LandPlot },
  { href: "/contracts", label: "Contracts", icon: FileSignature },
  { href: "/payments", label: "Payments", icon: Wallet },
];

const tab = "flex h-16 w-full flex-col items-center justify-center gap-1 text-[0.6875rem] font-medium transition-colors";

export function AdminTabs({ waiting = 0 }: { waiting?: number }) {
  const pathname = usePathname();
  const { setOpenMobile, openMobile } = useSidebar();
  const inTabs = TABS.some((t) => pathname.startsWith(t.href));

  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border/80 bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden print:hidden"
    >
      <ul className="grid grid-cols-5">
        {TABS.map((t) => {
          const active = pathname.startsWith(t.href);
          const badge = t.href === "/payments" && waiting > 0;
          return (
            <li key={t.href}>
              <Link
                href={t.href}
                aria-current={active ? "page" : undefined}
                aria-label={badge ? `${t.label}, ${waiting} waiting to be verified` : undefined}
                className={cn(tab, active ? "text-ink" : "text-grey")}
              >
                <span className="relative">
                  <t.icon className={cn("size-5", active && "text-cherry")} strokeWidth={active ? 2.2 : 1.8} />
                  {badge ? (
                    <span className="absolute -top-1.5 -right-2.5 min-w-4 rounded-full bg-cherry px-1 text-center text-[0.625rem] leading-4 font-semibold text-white tabular-nums">
                      {waiting > 9 ? "9+" : waiting}
                    </span>
                  ) : null}
                </span>
                {t.label}
              </Link>
            </li>
          );
        })}
        <li>
          <button
            type="button"
            onClick={() => setOpenMobile(true)}
            aria-expanded={openMobile}
            className={cn(tab, !inTabs || openMobile ? "text-ink" : "text-grey")}
          >
            <Menu className={cn("size-5", !inTabs && "text-cherry")} strokeWidth={!inTabs ? 2.2 : 1.8} />
            More
          </button>
        </li>
      </ul>
    </nav>
  );
}
