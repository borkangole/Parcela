"use server";

// Login accounts: add an admin, reset a password, sign someone out, deactivate.
// Admins only. Guards: nobody can deactivate themselves, and the last active admin stays.
import { and, eq, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { agents, auditLogs, user } from "@/db/schema";
import { AccountError, createLogin, resetPassword, setLoginActive, signOutEverywhere } from "@/lib/accounts";
import { MIN_PASSWORD } from "@/lib/passwords";
import { requirePermission } from "@/lib/session";

export type UserResult = { ok: true; message: string } | { ok: false; error: string };

function refresh() {
  revalidatePath("/users");
  revalidatePath("/agents");
}

function failed(err: unknown): UserResult {
  if (err instanceof AccountError) return { ok: false, error: err.message };
  throw err;
}

async function log(actorId: string, action: string, userId: string, after: Record<string, unknown> = {}) {
  await db.insert(auditLogs).values({ actorId, action, entity: "user", entityId: userId, after });
}

const NewAdmin = z.object({
  name: z.string().trim().min(2, "Enter their full name.").max(120),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "That email address doesn't look right."),
  password: z.string().min(MIN_PASSWORD, "The password needs at least 8 characters.").max(200),
});

/** Agents get their logins on the Agents page; this is for office staff and the owner. */
export async function createAdmin(input: unknown): Promise<UserResult> {
  const me = await requirePermission({ user: ["create"] });
  const parsed = NewAdmin.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form and try again." };
  const d = parsed.data;

  const [taken] = await db.select({ id: agents.id }).from(agents).where(eq(agents.email, d.email));
  if (taken) return { ok: false, error: "An agent already uses this email. Give that agent a login on the Agents page." };

  try {
    const id = await createLogin({ name: d.name, email: d.email, password: d.password, role: "admin" });
    await log(me.id, "user.created", id!, { name: d.name, email: d.email, role: "admin" });
  } catch (err) {
    return failed(err);
  }
  refresh();
  return { ok: true, message: `${d.name} can now sign in as an admin.` };
}

const Reset = z.object({ userId: z.string().min(1), password: z.string().max(200) });

export async function resetUserPassword(input: unknown): Promise<UserResult> {
  const me = await requirePermission({ user: ["set-password"], session: ["revoke"] });
  const parsed = Reset.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Something's wrong with that request. Reload the page and try again." };
  const { userId, password } = parsed.data;
  if (password.length < MIN_PASSWORD) return { ok: false, error: "The password needs at least 8 characters." };
  if (userId === me.id) return { ok: false, error: "Change your own password from your account menu instead." };

  try {
    await resetPassword(userId, password);
    await log(me.id, "user.password_reset", userId);
  } catch (err) {
    return failed(err);
  }
  refresh();
  return { ok: true, message: "Password changed. They've been signed out everywhere and need the new one." };
}

const ById = z.object({ userId: z.string().min(1) });

export async function signOutUser(input: unknown): Promise<UserResult> {
  const me = await requirePermission({ session: ["revoke"] });
  const parsed = ById.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Something's wrong with that request. Reload the page and try again." };
  if (parsed.data.userId === me.id) return { ok: false, error: "Use Sign out in your account menu to sign yourself out." };

  try {
    await signOutEverywhere(parsed.data.userId);
    await log(me.id, "user.signed_out", parsed.data.userId);
  } catch (err) {
    return failed(err);
  }
  refresh();
  return { ok: true, message: "Signed out on every phone and computer." };
}

const Active = z.object({ userId: z.string().min(1), active: z.boolean() });

export async function setUserActive(input: unknown): Promise<UserResult> {
  const me = await requirePermission({ user: ["ban"] });
  const parsed = Active.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Something's wrong with that request. Reload the page and try again." };
  const { userId, active } = parsed.data;
  if (userId === me.id) return { ok: false, error: "You can't deactivate your own account." };

  const [target] = await db.select().from(user).where(eq(user.id, userId));
  if (!target) return { ok: false, error: "That account no longer exists." };

  if (!active && target.role === "admin") {
    const others = await db
      .select({ id: user.id })
      .from(user)
      .where(and(eq(user.role, "admin"), eq(user.banned, false), ne(user.id, userId)));
    if (others.length === 0) return { ok: false, error: "This is the last active admin. Add another admin first." };
  }

  try {
    await setLoginActive(userId, active);
  } catch (err) {
    return failed(err);
  }

  // An agent's login and their agent record are switched on and off together.
  await db.transaction(async (tx) => {
    await tx.update(agents).set({ active }).where(eq(agents.userId, userId));
    await tx.insert(auditLogs).values({
      actorId: me.id,
      action: active ? "user.reactivated" : "user.deactivated",
      entity: "user",
      entityId: userId,
      after: { active },
    });
  });

  refresh();
  return { ok: true, message: active ? `${target.name} can sign in again.` : `${target.name} is deactivated and signed out.` };
}
