"use server";

// The Settings page: the standard contract terms, the project's details, and your own password.
import { APIError } from "better-auth/api";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { db } from "@/db";
import { auditLogs, projects } from "@/db/schema";
import { auth } from "@/lib/auth";
import { ContractDefaultsSchema, withDefaults } from "@/lib/contract-defaults";
import { brokeUniqueRule } from "@/lib/db-errors";
import { requirePermission, requireUser } from "@/lib/session";

export type SettingsResult = { ok: true; message: string } | { ok: false; error: string };

/** The project a form was for (it says which, so switching projects in another tab can't mix them up). */
async function project(id: unknown) {
  if (typeof id !== "string" || !id) return null;
  const [p] = await db.select().from(projects).where(eq(projects.id, id));
  return p ?? null;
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
  const was = withDefaults(p.contractDefaults);

  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  for (const k of Object.keys(next) as (keyof typeof next)[]) {
    if (was[k] !== next[k]) {
      before[k] = was[k];
      after[k] = next[k];
    }
  }
  // Saving the placeholders unchanged still counts: it confirms them.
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
});

export async function updateProjectDetails(raw: unknown): Promise<SettingsResult> {
  const user = await requirePermission({ settings: ["manage"] });
  const parsed = Project.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const { projectId, ...next } = parsed.data;

  const p = await project(projectId);
  if (!p) return { ok: false, error: "The project isn't set up yet. Run the seed first." };
  if (p.name === next.name && p.location === next.location && p.notes === next.notes) {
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
        before: { name: p.name, location: p.location, notes: p.notes },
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
