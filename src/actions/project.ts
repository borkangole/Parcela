"use server";

// Switching the subdivision you're working in.
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { PROJECT_COOKIE, getProjects } from "@/lib/project";
import { requireUser } from "@/lib/session";

export async function switchProject(slug: string): Promise<{ ok: boolean }> {
  await requireUser();
  const list = await getProjects();
  if (!list.some((p) => p.slug === slug)) return { ok: false };
  (await cookies()).set(PROJECT_COOKIE, slug, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", httpOnly: true });
  revalidatePath("/", "layout");
  return { ok: true };
}
