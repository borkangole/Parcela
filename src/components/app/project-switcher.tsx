"use client";

// Which subdivision you're working in: a menu at the top of the sidebar (dark) or of the
// agent's Lots tab (light). Switching reloads the pages that follow the project.
import { Check, ChevronsUpDown, MapPinned } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { switchProject } from "@/actions/project";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export type ProjectChoice = { slug: string; name: string; location: string | null; lots: number };

export function ProjectSwitcher({
  projects,
  current,
  tone = "dark",
}: {
  projects: ProjectChoice[];
  current: string;
  tone?: "dark" | "light";
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const now = projects.find((p) => p.slug === current) ?? projects[0];
  if (!now) return null;
  const dark = tone === "dark";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={pending}
        className={cn(
          "flex w-full items-center gap-2.5 rounded-md border px-2.5 py-2 text-left outline-none transition-colors focus-visible:ring-2",
          dark
            ? "border-white/10 bg-white/[0.04] text-white hover:bg-white/[0.08] focus-visible:ring-sidebar-ring data-popup-open:bg-white/[0.08]"
            : "border-border/80 bg-card text-ink hover:border-silver focus-visible:ring-ring",
          pending && "opacity-60",
        )}
        aria-label={`Project: ${now.name}. Change project`}
      >
        <MapPinned className={cn("size-4 shrink-0", dark ? "text-cherry" : "text-cherry")} />
        <span className="grid min-w-0 flex-1 leading-tight">
          <span className={cn("font-mono text-[0.5625rem] tracking-[0.18em] uppercase", dark ? "text-white/45" : "text-grey")}>
            Project
          </span>
          <span className="truncate text-[0.8125rem] font-medium">{pending ? "Switching…" : now.name}</span>
        </span>
        <ChevronsUpDown className={cn("size-4 shrink-0", dark ? "text-white/40" : "text-grey")} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={6} className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="px-2 py-1.5 text-[0.75rem]">Work in</DropdownMenuLabel>
          {projects.map((p) => (
            <DropdownMenuItem
              key={p.slug}
              className="gap-2.5 px-2 py-2"
              onClick={() => {
                if (p.slug === now.slug) return;
                start(async () => {
                  await switchProject(p.slug);
                  router.refresh();
                });
              }}
            >
              <span className="grid min-w-0 flex-1 leading-tight">
                <span className="truncate text-[0.8125rem] font-medium text-foreground">{p.name}</span>
                <span className="truncate text-[0.75rem] text-muted-foreground">
                  {p.lots} lots{p.location ? ` · ${p.location}` : ""}
                </span>
              </span>
              {p.slug === now.slug ? <Check className="size-4" /> : null}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
