// Proof of payment files: a deposit slip photo, a GCash screenshot, a PDF.
//
// Uploaded on their own first (POST /api/proofs), then tied to the reservation report or the
// payment they prove when that is saved. Only the office, and whoever uploaded a file, can open it.
import "server-only";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/db";
import { paymentProofs } from "@/db/schema";

export const MAX_PROOF_BYTES = 8 * 1024 * 1024;

/** What a file really is, from its first bytes (a name or a browser's word can lie). */
export function sniffProof(bytes: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | "application/pdf" | null {
  const at = (i: number, ...b: number[]) => b.every((v, k) => bytes[i + k] === v);
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  if (at(0, 0x25, 0x50, 0x44, 0x46)) return "application/pdf";
  return null;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Ties an uploaded proof to what it proves. Only a file this person uploaded that isn't tied
 * to anything yet; anything else is left alone. True when it was tied.
 */
export async function attachProof(
  tx: Tx,
  proofId: string | null | undefined,
  userId: string,
  to: { reportId: string } | { paymentId: string },
): Promise<boolean> {
  if (!proofId) return false;
  const rows = await tx
    .update(paymentProofs)
    .set(to)
    .where(
      and(
        eq(paymentProofs.id, proofId),
        eq(paymentProofs.uploadedById, userId),
        isNull(paymentProofs.reportId),
        isNull(paymentProofs.paymentId),
      ),
    )
    .returning({ id: paymentProofs.id });
  return rows.length > 0;
}

/** The first proof of each report or payment, by its id. Never the file itself, only its id. */
export async function proofsFor(of: "report" | "payment", ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const col = of === "report" ? paymentProofs.reportId : paymentProofs.paymentId;
  const rows = await db
    .select({ id: paymentProofs.id, owner: col })
    .from(paymentProofs)
    .where(inArray(col, ids))
    .orderBy(asc(paymentProofs.createdAt));
  const out = new Map<string, string>();
  for (const r of rows) if (r.owner && !out.has(r.owner)) out.set(r.owner, r.id);
  return out;
}
