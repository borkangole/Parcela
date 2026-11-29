// Which subdivision you're working in. Lots, the map, contracts, payments and reports follow
// it; people (inquiries, buyers, agents, logins) and commissions cover every project.
// The choice is kept in a cookie, so it stays the same from page to page and visit to visit.
import "server-only";
import { and, asc, count, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { cache } from "react";
import { db } from "@/db";
import { lots, projects } from "@/db/schema";
import type { Placement, ProjectPlan } from "@/data/plan-types";
import { planFor } from "@/data/projects";

export const PROJECT_COOKIE = "parcela-project";

export type ProjectRef = {
  id: string;
  slug: string;
  name: string;
  location: string | null;
  placement: Placement;
  plan: ProjectPlan;
};

/** Every project that has a plan, oldest first. */
export const getProjects = cache(async (): Promise<ProjectRef[]> => {
  const rows = await db.select().from(projects).orderBy(asc(projects.createdAt));
  return rows.flatMap((r) => {
    const plan = planFor(r.slug);
    if (!plan) return [];
    return [
      {
        id: r.id,
        slug: plan.slug,
        name: r.name,
        location: r.location,
        placement:
          r.mapLat != null && r.mapLng != null
            ? { lat: Number(r.mapLat), lng: Number(r.mapLng), rotation: Number(r.mapRotation) }
            : plan.placement,
        plan,
      },
    ];
  });
});

/** The project picked in the switcher; the first one if none is picked yet. */
export const getCurrentProject = cache(async (): Promise<ProjectRef | null> => {
  const list = await getProjects();
  const slug = (await cookies()).get(PROJECT_COOKIE)?.value;
  return list.find((p) => p.slug === slug) ?? list[0] ?? null;
});

/** For the switcher: each project with its number of lots for sale. */
export const getProjectChoices = cache(async () => {
  const list = await getProjects();
  const counts = await db
    .select({ projectId: lots.projectId, n: count() })
    .from(lots)
    .where(and(eq(lots.type, "SALEABLE")))
    .groupBy(lots.projectId);
  const by = new Map(counts.map((c) => [c.projectId, c.n]));
  return list.map((p) => ({ slug: p.slug, name: p.name, location: p.location, lots: by.get(p.id) ?? 0 }));
});
