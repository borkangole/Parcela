// Available lots, grouped by block. Tap one to start an inquiry for it.
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { formatNumber, formatPrice } from "@/lib/format";
import { ProjectSwitcher } from "@/components/app/project-switcher";
import { shortLotCode } from "@/data/projects";
import { getCurrentProject, getProjectChoices } from "@/lib/project";
import { getLotsPage } from "@/lib/queries/lots";
import { requirePermission } from "@/lib/session";

export const metadata: Metadata = { title: "Available lots | Parcela" };

export default function AgentLots() {
  return (
    <Suspense fallback={<LotsSkeleton />}>
      <AvailableLots />
    </Suspense>
  );
}

async function AvailableLots() {
  await connection();
  await requirePermission({ lot: ["view"] });
  const [project, choices] = await Promise.all([getCurrentProject(), getProjectChoices()]);
  const data = await getLotsPage(project);

  const available = (data?.lots ?? []).filter((l) => l.status === "AVAILABLE");
  const blocks = new Map<string, typeof available>();
  for (const lot of available) {
    const key = lot.block ?? "Other";
    blocks.set(key, [...(blocks.get(key) ?? []), lot]);
  }

  return (
    <div className="dash-enter space-y-8">
      {choices.length > 1 && project ? <ProjectSwitcher projects={choices} current={project.slug} tone="light" /> : null}
      <div>
        <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase">{data?.project.name}</p>
        <h1 className="mt-2 text-[1.75rem] leading-tight font-semibold tracking-[-0.02em] text-ink">
          {available.length} lots available
        </h1>
        <p className="mt-1 text-[0.875rem] text-grey">Updated live. Tap a lot to log an inquiry for it.</p>
      </div>

      {[...blocks.entries()].map(([block, lots]) => (
        <section key={block}>
          <h2 className="mb-3 flex items-baseline justify-between text-[0.875rem] font-semibold text-ink">
            Block {block}
            <span className="text-[0.8125rem] font-normal text-grey">{lots.length} available</span>
          </h2>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {lots.map((l) => (
              <li key={l.code}>
                <Link
                  href={`/agent?lot=${encodeURIComponent(l.code)}`}
                  className="block rounded-md border border-border/80 bg-card px-4 py-3 transition-colors hover:border-silver active:bg-muted/60"
                >
                  <p className="text-[0.9375rem] font-semibold text-ink tabular-nums">{shortLotCode(l.code)}</p>
                  <p className="text-[0.8125rem] text-grey tabular-nums">{formatNumber(l.area)} sq.m.</p>
                  {l.totalPrice ? (
                    <p className="mt-1 text-[0.8125rem] font-medium text-ink tabular-nums">{formatPrice(l.totalPrice)}</p>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {available.length === 0 ? (
        <p className="rounded-md bg-muted/60 px-4 py-8 text-center text-[0.875rem] text-grey">
          No lots are available right now.
        </p>
      ) : null}
    </div>
  );
}

function LotsSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-3 w-20" />
      <Skeleton className="h-8 w-52" />
      <div className="grid grid-cols-2 gap-2 pt-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-16 rounded-md" />
        ))}
      </div>
    </div>
  );
}
