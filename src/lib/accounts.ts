// Login accounts, through Better Auth's admin API. Server only.
//
// Each call passes the signed-in admin's request headers, so Better Auth checks their
// permission again and refuses anything their role doesn't allow.
import "server-only";
import { APIError } from "better-auth/api";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";

export class AccountError extends Error {}

/** Better Auth's errors, in words an admin can act on. */
function explain(err: unknown): never {
  if (err instanceof APIError) {
    const code = (err.body as { code?: string } | undefined)?.code ?? "";
    const messages: Record<string, string> = {
      USER_ALREADY_EXISTS: "Another account already uses this email.",
      USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "Another account already uses this email.",
      PASSWORD_TOO_SHORT: "The password needs at least 8 characters.",
      PASSWORD_TOO_LONG: "That password is too long.",
      INVALID_EMAIL: "That email address doesn't look right.",
      YOU_CANNOT_BAN_YOURSELF: "You can't deactivate your own account.",
      USER_NOT_FOUND: "That account no longer exists.",
    };
    throw new AccountError(messages[code] ?? err.message ?? "The account change didn't go through.");
  }
  throw err;
}

export async function createLogin(input: { name: string; email: string; password: string; role: "admin" | "agent" }) {
  try {
    const res = await auth.api.createUser({
      body: { name: input.name, email: input.email, password: input.password, role: input.role },
      headers: await headers(),
    });
    return res.user.id;
  } catch (err) {
    explain(err);
  }
}

/** New password; every device they're signed in on is signed out. */
export async function resetPassword(userId: string, password: string) {
  try {
    const h = await headers();
    await auth.api.setUserPassword({ body: { userId, newPassword: password }, headers: h });
    await auth.api.revokeUserSessions({ body: { userId }, headers: h });
  } catch (err) {
    explain(err);
  }
}

export async function signOutEverywhere(userId: string) {
  try {
    await auth.api.revokeUserSessions({ body: { userId }, headers: await headers() });
  } catch (err) {
    explain(err);
  }
}

/** Deactivating blocks sign-in and signs them out everywhere. Reactivating lets them back in. */
export async function setLoginActive(userId: string, active: boolean) {
  try {
    const h = await headers();
    if (active) await auth.api.unbanUser({ body: { userId }, headers: h });
    else await auth.api.banUser({ body: { userId, banReason: "Deactivated by an admin" }, headers: h });
  } catch (err) {
    explain(err);
  }
}

/** Undo a login created a moment ago, if saving the rest failed. */
export async function removeLogin(userId: string) {
  try {
    await auth.api.removeUser({ body: { userId }, headers: await headers() });
  } catch {
    // Best effort: an orphan login with no agent is visible on the Users page.
  }
}
