"use client";

// The tabs at the bottom of an agent's phone: inquiries, available lots, their calendar, their account.
import { CalendarDays, CircleUserRound, LandPlot, MessageSquareText } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/agent", label: "Inquiries", icon: MessageSquareText },
  { href: "/agent/lots", label: "Lots", icon: LandPlot },
  { href: "/agent/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/agent/account", label: "Account", icon: CircleUserRound },
];

export function AgentTabs() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Agent"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-border/80 bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
    >
      <ul className="mx-auto grid max-w-xl grid-cols-4">
        {TABS.map((t) => {
          const active = pathname === t.href;
          return (
            <li key={t.href}>
              <Link
                href={t.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-16 flex-col items-center justify-center gap-1 text-[0.8125rem] font-medium transition-colors",
                  active ? "font-semibold text-ink" : "text-grey hover:text-ink",
                )}
              >
                <t.icon className={cn("size-6", active && "text-cherry")} strokeWidth={active ? 2.2 : 1.8} />
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
