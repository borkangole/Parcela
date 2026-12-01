// The subdivisions. Every page covers all of them at once; each lot, contract and report row
// says which subdivision it belongs to.
import "server-only";
import { asc } from "drizzle-orm";
import { cache } from "react";
import { db } from "@/db";
import { projects } from "@/db/schema";
import type { Placement, ProjectPlan } from "@/data/plan-types";
import { planFor } from "@/data/projects";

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
