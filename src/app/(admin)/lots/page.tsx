// Lots: every saleable lot in Costa Preciosa on the map and in a table, and each lot's
// price, papers, availability and history. Open a lot straight away with /lots?lot=466-E.
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { PageTitle } from "@/components/app/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { formatNumber } from "@/lib/format";
import { can } from "@/lib/permissions";
import { getLotsPage } from "@/lib/queries/lots";
import { requirePermission } from "@/lib/session";
import { LotsWorkspace } from "./lots-workspace";

export const metadata: Metadata = { title: "Lots | Parcela" };

export default function LotsPage({ searchParams }: PageProps<"/lots">) {
  return (
    <Suspense fallback={<LotsSkeleton />}>
      <Lots searchParams={searchParams} />
    </Suspense>
  );
}

async function Lots({ searchParams }: Pick<PageProps<"/lots">, "searchParams">) {
  await connection();
  const user = await requirePermission({ lot: ["view"] });
  const [data, params] = await Promise.all([getLotsPage(), searchParams]);

  if (!data) {
    return (
      <PageTitle eyebrow="Inventory" title="Lots">
        The database has no project. Run <code className="text-ink">npm run db:seed</code> to load Costa Preciosa.
      </PageTitle>
    );
  }

  const area = data.lots.reduce((n, l) => n + l.area, 0);
  const available = data.lots.filter((l) => l.status === "AVAILABLE").length;
  const requested = typeof params.lot === "string" ? params.lot.toUpperCase() : null;
  const initialLot = data.lots.find((l) => l.code === requested || l.code === `466-${requested}`)?.code ?? null;

  return (
    <div className="dash-enter">
      <PageTitle eyebrow="Inventory" title="Lots">
        {data.lots.length} saleable lots · {formatNumber(Math.round(area))} sq.m. · {available} available
      </PageTitle>
      <LotsWorkspace
        lots={data.lots}
        events={data.events}
        placement={data.placement}
        initialLot={initialLot}
        canManage={can(user.role, { lot: ["manage"] })}
      />
    </div>
  );
}

function LotsSkeleton() {
  return (
    <div className="space-y-6">
      <div className="mb-8 space-y-3">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-8 w-40" />
      </div>
      <Skeleton className="h-[30rem] rounded-lg" />
      <Skeleton className="h-[24rem] rounded-lg" />
    </div>
  );
}
