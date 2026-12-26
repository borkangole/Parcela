// The Settings page: the project's details and the standard contract terms.
import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { lots, projects } from "@/db/schema";
import { type ContractDefaults, withDefaults } from "@/lib/contract-defaults";

/** The terms a new contract in this project starts from. */
export async function getContractDefaults(projectId: string | undefined): Promise<ContractDefaults> {
  if (!projectId) return withDefaults(null);
  const [p] = await db.select().from(projects).where(eq(projects.id, projectId));
  return withDefaults(p?.contractDefaults, p?.slug);
}

export type ProjectSettings = {
  id: string;
  name: string;
  location: string | null;
  notes: string | null;
  /** Who signs receipts as the owner. */
  ownerName: string | null;
  /** Agents see it and can sell in it. */
  openToAgents: boolean;
  /** Agents may report reservations they collected. */
  agentsReport: boolean;
  grossArea: number;
  saleableLots: number;
  defaults: ContractDefaults;
  /** False while the terms are still the starting ones from the contracts (nobody has saved them yet). */
  defaultsSaved: boolean;
};

export async function getProjectSettings(projectId: string | undefined): Promise<ProjectSettings | null> {
  if (!projectId) return null;
  const [p] = await db.select().from(projects).where(eq(projects.id, projectId));
  if (!p) return null;
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(lots)
    .where(and(eq(lots.projectId, p.id), eq(lots.type, "SALEABLE")));
  return {
    id: p.id,
    name: p.name,
    location: p.location,
    notes: p.notes,
    ownerName: p.ownerName,
    openToAgents: p.openToAgents,
    agentsReport: p.agentsReport,
    grossArea: Number(p.grossArea),
    saleableLots: n,
    defaults: withDefaults(p.contractDefaults, p.slug),
    defaultsSaved: p.contractDefaults !== null,
  };
}
