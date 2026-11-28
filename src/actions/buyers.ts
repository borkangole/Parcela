"use server";

// Editing a buyer's contact details. Buyers are added when a lot is reserved.
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { auditLogs, buyers } from "@/db/schema";
import { requirePermission } from "@/lib/session";

export type BuyerResult = { ok: true; message: string } | { ok: false; error: string };

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => s || null);

const Buyer = z.object({
  id: z.string().min(1),
  fullName: z.string().trim().min(2, "Enter the buyer's full name.").max(120),
  phone: text(40),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(200)
    .transform((s) => s || null)
    .refine((s) => s === null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s), "That email address doesn't look right."),
  address: text(300),
  notes: text(1000),
});

export async function updateBuyer(raw: unknown): Promise<BuyerResult> {
  const user = await requirePermission({ buyer: ["manage"] });
  const parsed = Buyer.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const { id, ...next } = parsed.data;

  const [was] = await db.select().from(buyers).where(eq(buyers.id, id));
  if (!was) return { ok: false, error: "That buyer no longer exists." };

  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  for (const k of Object.keys(next) as (keyof typeof next)[]) {
    if (was[k] !== next[k]) {
      before[k] = was[k];
      after[k] = next[k];
    }
  }
  if (Object.keys(after).length === 0) return { ok: true, message: "Nothing changed." };

  await db.transaction(async (tx) => {
    await tx.update(buyers).set(next).where(eq(buyers.id, id));
    await tx.insert(auditLogs).values({ actorId: user.id, action: "buyer.updated", entity: "buyer", entityId: id, before, after });
  });
  revalidatePath("/buyers");
  revalidatePath("/contracts");
  return { ok: true, message: "Saved." };
}
