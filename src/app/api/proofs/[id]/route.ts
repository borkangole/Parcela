// Open a proof of payment. The office sees every one; anyone else only the files they uploaded.
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { paymentProofs } from "@/db/schema";
import { can } from "@/lib/permissions";
import { getSession } from "@/lib/session";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return new Response("Sign in to see this file.", { status: 401 });
  const { id } = await params;
  const [proof] = await db.select().from(paymentProofs).where(eq(paymentProofs.id, id));
  const office = can(session.user.role, { payment: ["verify"] });
  if (!proof || (!office && proof.uploadedById !== session.user.id)) return new Response("Not found.", { status: 404 });

  const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" }[proof.contentType] ?? "bin";
  const name = proof.fileName.replace(/[^\w.\- ]+/g, "_").replace(/\.[^.]*$/, "") || "proof";
  return new Response(new Uint8Array(proof.data), {
    headers: {
      "Content-Type": proof.contentType,
      "Content-Length": String(proof.size),
      "Content-Disposition": `inline; filename="${name}.${ext}"`,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      // A picture runs nothing. (Chrome won't show a PDF under a sandbox, so PDFs go without.)
      ...(proof.contentType === "application/pdf" ? {} : { "Content-Security-Policy": "default-src 'none'; sandbox" }),
    },
  });
}
