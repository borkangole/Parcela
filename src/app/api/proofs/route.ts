// Upload a proof of payment (multipart form, field "file"). Answers { id }, which the reservation
// report or payment form then sends with the rest, to tie the file to it.
import { NextResponse } from "next/server";
import { db } from "@/db";
import { paymentProofs } from "@/db/schema";
import { MAX_PROOF_BYTES, sniffProof } from "@/lib/proofs";
import { getSession } from "@/lib/session";

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in again, then attach the file." }, { status: 401 });

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Pick a photo or a PDF." }, { status: 400 });
  if (file.size > MAX_PROOF_BYTES) return NextResponse.json({ error: "That file is over 8 MB. Send a smaller photo." }, { status: 413 });

  const data = Buffer.from(await file.arrayBuffer());
  const contentType = sniffProof(data);
  if (!contentType) return NextResponse.json({ error: "Attach a photo (JPG, PNG, WebP) or a PDF." }, { status: 415 });

  const [row] = await db
    .insert(paymentProofs)
    .values({
      fileName: (file.name || "proof").slice(0, 120),
      contentType,
      size: data.length,
      data,
      uploadedById: session.user.id,
    })
    .returning({ id: paymentProofs.id });
  return NextResponse.json({ id: row.id });
}
