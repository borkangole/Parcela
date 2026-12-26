"use server";

// The Settings page: which subdivisions you see, the standard contract terms, the project's
// details, and your own password.
import { APIError } from "better-auth/api";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { db } from "@/db";
import { auditLogs, projects, userSettings } from "@/db/schema";
import { auth } from "@/lib/auth";
import { ContractDefaultsSchema, withDefaults } from "@/lib/contract-defaults";
import { brokeUniqueRule } from "@/lib/db-errors";
import { requirePermission, requireUser } from "@/lib/session";

export type SettingsResult = { ok: true; message: string } | { ok: false; error: string };

/** The project a form was for (each form says which, so two subdivisions' forms can't mix up). */
async function project(id: unknown) {
  if (typeof id !== "string" || !id) return null;
  const [p] = await db.select().from(projects).where(eq(projects.id, id));
  return p ?? null;
}

// ─────────────────────────── Subdivisions you see ───────────────────────────

/**
 * Which subdivisions you see across the app: some of them, or all (an empty list). Only for
 * you; everyone else keeps their own choice. Anyone signed in can set their own.
 */
export async function setShownSubdivisions(raw: unknown): Promise<SettingsResult> {
  const me = await requireUser();
  const parsed = z.array(z.string()).max(20).safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Pick the subdivisions to show." };
  const known = (await db.select({ slug: projects.slug }).from(projects)).flatMap((p) => (p.slug ? [p.slug] : []));
  const picked = [...new Set(parsed.data)].filter((s) => known.includes(s));
  if (parsed.data.length && !picked.length) return { ok: false, error: "That subdivision isn't set up. Run the seed first." };
  // Every one picked is the same as all of them, and stays right when a subdivision is added.
  const value = picked.length === known.length ? [] : picked;

  await db
    .insert(userSettings)
    .values({ userId: me.id, subdivisions: value })
    .onConflictDoUpdate({ target: userSettings.userId, set: { subdivisions: value, updatedAt: new Date() } });
  revalidatePath("/", "layout");
  return { ok: true, message: value.length ? "Showing only the subdivision you picked." : "Showing every subdivision." };
}

// ─────────────────────────── Emails ───────────────────────────

/** Turns Parcela's emails to you on or off. Anyone signed in can set their own. */
export async function setMyEmails(raw: unknown): Promise<SettingsResult> {
  const me = await requireUser();
  const parsed = z.boolean().safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Pick on or off." };
  await db
    .insert(userSettings)
    .values({ userId: me.id, emails: parsed.data })
    .onConflictDoUpdate({ target: userSettings.userId, set: { emails: parsed.data, updatedAt: new Date() } });
  revalidatePath("/agent/account");
  revalidatePath("/settings");
  return { ok: true, message: parsed.data ? "Emails are on." : "Emails are off." };
}

// ─────────────────────────── Open to agents ───────────────────────────

/** Opens a subdivision to agents, or keeps it for the office only while it's set up. */
export async function setOpenToAgents(projectId: string, open: boolean): Promise<SettingsResult> {
  const user = await requirePermission({ settings: ["manage"] });
  if (typeof open !== "boolean") return { ok: false, error: "Pick on or off." };
  const p = await project(projectId);
  if (!p) return { ok: false, error: "The project isn't set up yet. Run the seed first." };
  if (p.openToAgents === open) return { ok: true, message: "Nothing changed." };
  await db.transaction(async (tx) => {
    await tx.update(projects).set({ openToAgents: open }).where(eq(projects.id, p.id));
    await tx.insert(auditLogs).values({
      actorId: user.id,
      action: "project.opened_to_agents",
      entity: "project",
      entityId: p.id,
      before: { open: p.openToAgents },
      after: { open },
    });
  });
  revalidatePath("/", "layout");
  return { ok: true, message: open ? `Agents now see ${p.name}.` : `${p.name} is for the office only now.` };
}

/** Lets agents report reservations they collected, or leaves reserving to the office (agents bring leads). */
export async function setAgentsReport(projectId: string, on: boolean): Promise<SettingsResult> {
  const user = await requirePermission({ settings: ["manage"] });
  if (typeof on !== "boolean") return { ok: false, error: "Pick on or off." };
  const p = await project(projectId);
  if (!p) return { ok: false, error: "The project isn't set up yet. Run the seed first." };
  if (p.agentsReport === on) return { ok: true, message: "Nothing changed." };
  await db.transaction(async (tx) => {
    await tx.update(projects).set({ agentsReport: on }).where(eq(projects.id, p.id));
    await tx.insert(auditLogs).values({
      actorId: user.id,
      action: "project.agents_report",
      entity: "project",
      entityId: p.id,
      before: { on: p.agentsReport },
      after: { on },
    });
  });
  revalidatePath("/", "layout");
  return {
    ok: true,
    message: on ? `Agents can report reservations in ${p.name}.` : `In ${p.name}, agents add inquiries and the office reserves.`,
  };
}

// ─────────────────────────── Standard contract terms ───────────────────────────

export async function updateContractDefaults(raw: unknown): Promise<SettingsResult> {
  const user = await requirePermission({ settings: ["manage"] });
  const { projectId, ...terms } = (raw ?? {}) as Record<string, unknown>;
  const parsed = ContractDefaultsSchema.safeParse(terms);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const next = parsed.data;

  const p = await project(projectId);
  if (!p) return { ok: false, error: "The project isn't set up yet. Run the seed first." };
  const was = withDefaults(p.contractDefaults, p.slug);

  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  for (const k of Object.keys(next) as (keyof typeof next)[]) {
    if (was[k] !== next[k]) {
      before[k] = was[k];
      after[k] = next[k];
    }
  }
  // Saving the starting terms unchanged still counts: it confirms them.
  if (Object.keys(after).length === 0 && p.contractDefaults !== null) return { ok: true, message: "Nothing changed." };

  await db.transaction(async (tx) => {
    await tx.update(projects).set({ contractDefaults: next }).where(eq(projects.id, p.id));
    await tx.insert(auditLogs).values({
      actorId: user.id,
      action: "settings.contract_terms_updated",
      entity: "project",
      entityId: p.id,
      before,
      after: Object.keys(after).length ? after : { confirmed: true },
    });
  });
  revalidatePath("/settings");
  revalidatePath("/contracts/new");
  return { ok: true, message: "Saved. New contracts start from these terms; existing ones keep theirs." };
}

// ─────────────────────────── Project details ───────────────────────────

const Project = z.object({
  projectId: z.string().min(1),
  name: z.string().trim().min(2, "Enter the project's name.").max(80),
  location: z
    .string()
    .trim()
    .max(200)
    .transform((s) => s || null),
  notes: z
    .string()
    .trim()
    .max(2000)
    .transform((s) => s || null),
  ownerName: z
    .string()
    .trim()
    .max(80, "That name is too long.")
    .transform((s) => s || null),
});

export async function updateProjectDetails(raw: unknown): Promise<SettingsResult> {
  const user = await requirePermission({ settings: ["manage"] });
  const parsed = Project.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const { projectId, ...next } = parsed.data;

  const p = await project(projectId);
  if (!p) return { ok: false, error: "The project isn't set up yet. Run the seed first." };
  if (p.name === next.name && p.location === next.location && p.notes === next.notes && p.ownerName === next.ownerName) {
    return { ok: true, message: "Nothing changed." };
  }

  try {
    await db.transaction(async (tx) => {
      await tx.update(projects).set(next).where(eq(projects.id, p.id));
      await tx.insert(auditLogs).values({
        actorId: user.id,
        action: "project.updated",
        entity: "project",
        entityId: p.id,
        before: { name: p.name, location: p.location, notes: p.notes, ownerName: p.ownerName },
        after: next,
      });
    });
  } catch (err) {
    if (brokeUniqueRule(err, "projects_name_unique")) return { ok: false, error: "Another project already has that name." };
    throw err;
  }
  revalidatePath("/", "layout");
  return { ok: true, message: "Saved." };
}

// ─────────────────────────── Your own password ───────────────────────────

const Password = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password."),
    newPassword: z.string().min(8, "The new password needs at least 8 characters.").max(128, "That password is too long."),
    confirm: z.string(),
    signOutOthers: z.boolean(),
  })
  .refine((d) => d.newPassword === d.confirm, { message: "The two new passwords don't match." })
  .refine((d) => d.newPassword !== d.currentPassword, { message: "The new password is the same as the current one." });

/** Anyone signed in can change their own password. Their current one is checked first. */
export async function changeOwnPassword(raw: unknown): Promise<SettingsResult> {
  const user = await requireUser();
  const parsed = Password.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const { currentPassword, newPassword, signOutOthers } = parsed.data;

  try {
    const h = await headers();
    // Two steps on purpose: Better Auth's own "revoke other sessions" option replaces this
    // session too, which signs the person out of the page they're on. This keeps theirs.
    await auth.api.changePassword({ body: { currentPassword, newPassword, revokeOtherSessions: false }, headers: h });
    if (signOutOthers) await auth.api.revokeOtherSessions({ headers: h });
  } catch (err) {
    if (err instanceof APIError) {
      const code = (err.body as { code?: string } | undefined)?.code ?? "";
      if (code === "INVALID_PASSWORD") return { ok: false, error: "Your current password isn't right." };
      if (code === "PASSWORD_TOO_SHORT") return { ok: false, error: "The new password needs at least 8 characters." };
      if (code === "PASSWORD_TOO_LONG") return { ok: false, error: "That password is too long." };
      return { ok: false, error: err.message || "The password didn't change. Try again." };
    }
    throw err;
  }

  await db.insert(auditLogs).values({
    actorId: user.id,
    action: "user.password_changed",
    entity: "user",
    entityId: user.id,
    after: { signedOutOtherDevices: signOutOthers },
  });
  return {
    ok: true,
    message: signOutOthers ? "Password changed. Your other devices are signed out." : "Password changed.",
  };
}
