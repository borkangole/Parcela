"use server";

// Changes to a lot from the Lots page. Admins only; every change is written to the audit log.
// Reserved and Sold are never set by hand: they follow the lot's contract (Step 7).
import { and, asc, desc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { auditLogs, lots, projects } from "@/db/schema";
import { areaToMilli, centavosToString, perSqmFromTotal, toCentavos, totalFromPerSqm } from "@/lib/money";
import { requirePermission } from "@/lib/session";

export type ActionResult = { ok: true; message: string } | { ok: false; error: string };

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => s || null);

const Details = z.object({
  code: z.string().min(1),
  basis: z.enum(["perSqm", "total"]),
  price: z.string().trim().max(20),
  titleNo: optionalText(60),
  taxDeclarationNo: optionalText(60),
  notes: optionalText(500),
});

async function findLot(code: string) {
  const [project] = await db.select({ id: projects.id }).from(projects).orderBy(asc(projects.createdAt)).limit(1);
  if (!project) return null;
  const [lot] = await db
    .select()
    .from(lots)
    .where(and(eq(lots.projectId, project.id), eq(lots.code, code), eq(lots.type, "SALEABLE")));
  return lot ?? null;
}

function refresh() {
  revalidatePath("/lots");
  revalidatePath("/dashboard");
  revalidatePath("/agent");
}

/** Price, title and tax declaration numbers, and notes. */
export async function saveLotDetails(input: unknown): Promise<ActionResult> {
  const user = await requirePermission({ lot: ["manage"] });
  const parsed = Details.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Some details are too long or missing. Check the form and try again." };
  const d = parsed.data;

  const lot = await findLot(d.code);
  if (!lot) return { ok: false, error: "That lot no longer exists." };

  // Price: typed per sq.m. or as a total; the other is worked out from the lot's area.
  let pricePerSqm: string | null = null;
  let totalPrice: string | null = null;
  if (d.price) {
    const typed = toCentavos(d.price);
    if (typed === null) return { ok: false, error: "Enter the price as a number, like 3500 or 3,500.50." };
    if (typed <= BigInt(0)) return { ok: false, error: "The price must be more than zero." };
    const area = areaToMilli(lot.area);
    const per = d.basis === "perSqm" ? typed : perSqmFromTotal(typed, area);
    const total = d.basis === "total" ? typed : totalFromPerSqm(typed, area);
    pricePerSqm = centavosToString(per);
    totalPrice = centavosToString(total);
  }

  // "1500.00" from the database and "1500.00" from the form are the same price.
  const samePrice = (a: string | null, b: string | null) => (a === null || b === null ? a === b : Number(a) === Number(b));
  const priceChanged = !samePrice(lot.pricePerSqm, pricePerSqm) || !samePrice(lot.totalPrice, totalPrice);
  if (priceChanged && (lot.status === "RESERVED" || lot.status === "SOLD")) {
    return { ok: false, error: "This lot's price is fixed by its contract and can't be changed here." };
  }

  const next = { pricePerSqm, totalPrice, titleNo: d.titleNo, taxDeclarationNo: d.taxDeclarationNo, notes: d.notes };
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  for (const key of Object.keys(next) as (keyof typeof next)[]) {
    const was = lot[key];
    const now = next[key];
    const same = key === "pricePerSqm" || key === "totalPrice" ? samePrice(was, now) : was === now;
    if (!same) {
      before[key] = was;
      after[key] = now;
    }
  }
  if (Object.keys(after).length === 0) return { ok: true, message: "Nothing changed." };

  await db.transaction(async (tx) => {
    await tx.update(lots).set(next).where(eq(lots.id, lot.id));
    await tx.insert(auditLogs).values({
      actorId: user.id,
      action: "lot.updated",
      entity: "lot",
      entityId: lot.id,
      before,
      after,
    });
  });

  refresh();
  return { ok: true, message: "Saved." };
}

const Hold = z.object({
  code: z.string().min(1),
  hold: z.boolean(),
  reason: z.string().trim().max(500),
});

/** Put an available lot on hold (with a reason), or release a lot on hold for sale. */
export async function setLotHold(input: unknown): Promise<ActionResult> {
  const user = await requirePermission({ lot: ["manage"] });
  const parsed = Hold.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Something's wrong with that request. Reload the page and try again." };
  const { code, hold, reason } = parsed.data;
  if (hold && reason.length < 3) return { ok: false, error: "Say why the lot is on hold, so others know." };

  const lot = await findLot(code);
  if (!lot) return { ok: false, error: "That lot no longer exists." };

  const from = hold ? "AVAILABLE" : "UNAVAILABLE";
  const to = hold ? "UNAVAILABLE" : "AVAILABLE";
  if (lot.status !== from) {
    return {
      ok: false,
      error:
        lot.status === "RESERVED" || lot.status === "SOLD"
          ? "This lot has a contract, so its status follows the contract."
          : "This lot's status just changed. Reload the page to see it.",
    };
  }

  // On hold, the reason goes in the notes. On release, those notes go too, unless someone
  // has written something else in them since.
  let notes = hold ? reason : lot.notes;
  if (!hold && lot.notes) {
    const [lastHold] = await db
      .select({ after: auditLogs.after })
      .from(auditLogs)
      .where(and(eq(auditLogs.entity, "lot"), eq(auditLogs.entityId, lot.id), eq(auditLogs.action, "lot.put_on_hold")))
      .orderBy(desc(auditLogs.createdAt))
      .limit(1);
    if ((lastHold?.after as { reason?: string } | null)?.reason === lot.notes) notes = null;
  }
  const updated = await db.transaction(async (tx) => {
    // Only if nobody changed it in the meantime (for example, a contract was just signed).
    const rows = await tx
      .update(lots)
      .set({ status: to, notes })
      .where(and(eq(lots.id, lot.id), eq(lots.status, from)))
      .returning({ id: lots.id });
    if (rows.length === 0) return false;
    await tx.insert(auditLogs).values({
      actorId: user.id,
      action: hold ? "lot.put_on_hold" : "lot.released",
      entity: "lot",
      entityId: lot.id,
      before: { status: from, notes: lot.notes },
      after: { status: to, notes, ...(reason ? { reason } : {}) },
    });
    return true;
  });
  if (!updated) return { ok: false, error: "This lot's status just changed. Reload the page to see it." };

  refresh();
  return { ok: true, message: hold ? `Lot ${code} is on hold.` : `Lot ${code} is available for sale again.` };
}
