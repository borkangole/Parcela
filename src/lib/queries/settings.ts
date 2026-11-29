// The Settings page: the project's details and the standard contract terms.
import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { lots, projects } from "@/db/schema";
import { type ContractDefaults, withDefaults } from "@/lib/contract-defaults";

/** The one project (Costa Preciosa). */
async function firstProject() {
  const [p] = await db.select().from(projects).orderBy(asc(projects.createdAt)).limit(1);
  return p ?? null;
}

/** The terms a new contract starts from. */
export async function getContractDefaults(): Promise<ContractDefaults> {
  const p = await firstProject();
  return withDefaults(p?.contractDefaults);
}

export type ProjectSettings = {
  id: string;
  name: string;
  location: string | null;
  notes: string | null;
  grossArea: number;
  saleableLots: number;
  defaults: ContractDefaults;
  /** False while the terms are still the built-in placeholders (nobody has saved them yet). */
  defaultsSaved: boolean;
};

export async function getProjectSettings(): Promise<ProjectSettings | null> {
  const p = await firstProject();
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
    grossArea: Number(p.grossArea),
    saleableLots: n,
    defaults: withDefaults(p.contractDefaults),
    defaultsSaved: p.contractDefaults !== null,
  };
}
