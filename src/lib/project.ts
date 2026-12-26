// The subdivisions. Pages show the ones each person picked in Settings (all of them unless
// they picked otherwise); each lot, contract and report row says which subdivision it's in.
import "server-only";
import { and, asc, count, eq } from "drizzle-orm";
import { cache } from "react";
import { db } from "@/db";
import { agentProjects, agents, lots, projects, userSettings } from "@/db/schema";
import { can } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import type { Placement, ProjectPlan } from "@/data/plan-types";
import { planFor } from "@/data/projects";

export type ProjectRef = {
  id: string;
  slug: string;
  name: string;
  location: string | null;
  placement: Placement;
  plan: ProjectPlan;
  /** Agents see it and can sell in it. Off: the office only. */
  openToAgents: boolean;
  /** Agents may report reservations here. Off: they add inquiries, the office reserves. */
  agentsReport: boolean;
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
        openToAgents: r.openToAgents,
        agentsReport: r.agentsReport,
      },
    ];
  });
});

/** The subdivision slugs this person picked in Settings; empty means all of them. */
export const getMySubdivisions = cache(async (): Promise<string[]> => {
  const me = await requireUser();
  const [row] = await db
    .select({ subdivisions: userSettings.subdivisions })
    .from(userSettings)
    .where(eq(userSettings.userId, me.id));
  return row?.subdivisions ?? [];
});

/** Whether Parcela emails this person (on unless they turned it off). */
export const getMyEmails = cache(async (): Promise<boolean> => {
  const me = await requireUser();
  const [row] = await db.select({ emails: userSettings.emails }).from(userSettings).where(eq(userSettings.userId, me.id));
  return row?.emails ?? true;
});

/**
 * The subdivisions this person may see at all. Admins: every one. An agent: the ones an admin
 * assigned them to on the Agents page (none, until they're assigned), if they're open to agents.
 */
export const getAllowedProjects = cache(async (): Promise<ProjectRef[]> => {
  const [me, list] = await Promise.all([requireUser(), getProjects()]);
  if (can(me.role, { agent: ["manage"] })) return list;
  const rows = await db
    .select({ projectId: agentProjects.projectId })
    .from(agentProjects)
    .innerJoin(agents, eq(agents.id, agentProjects.agentId))
    .where(eq(agents.userId, me.id));
  return list.filter((p) => p.openToAgents && rows.some((r) => r.projectId === p.id));
});

/**
 * The subdivisions this person sees. Admins: the ones they picked, or all. Agents: always every
 * one the office assigned them to; they don't choose.
 */
export const getShownProjects = cache(async (): Promise<ProjectRef[]> => {
  const [me, list, picked] = await Promise.all([requireUser(), getAllowedProjects(), getMySubdivisions()]);
  if (!can(me.role, { agent: ["manage"] })) return list;
  const chosen = list.filter((p) => picked.includes(p.slug));
  return chosen.length ? chosen : list;
});

/** Their ids, for the queries; undefined when every subdivision is shown (no filter needed). */
export async function getShownProjectIds(): Promise<string[] | undefined> {
  const [list, shown] = await Promise.all([getProjects(), getShownProjects()]);
  return shown.length === list.length ? undefined : shown.map((p) => p.id);
}

/** The ids of the subdivisions this person may see; undefined for every one (no filter needed). */
export async function getAllowedProjectIds(): Promise<string[] | undefined> {
  const [list, allowed] = await Promise.all([getProjects(), getAllowedProjects()]);
  return allowed.length === list.length ? undefined : allowed.map((p) => p.id);
}

/** For the picker in Settings: every subdivision with its number of lots for sale. */
export async function getSubdivisionOptions() {
  const [list, counts] = await Promise.all([
    getAllowedProjects(),
    db
      .select({ projectId: lots.projectId, n: count() })
      .from(lots)
      .where(and(eq(lots.type, "SALEABLE")))
      .groupBy(lots.projectId),
  ]);
  const by = new Map(counts.map((c) => [c.projectId, c.n]));
  return list.map((p) => ({ slug: p.slug, name: p.name, location: p.location, lots: by.get(p.id) ?? 0 }));
}
