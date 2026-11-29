// Opens a lot from anywhere, whichever subdivision it's in: makes that subdivision the current
// project, then shows the lot on the Lots page. Used by the dashboard, which covers every
// subdivision at once. /lots/open?lot=3668-A-4-C-3
import { eq } from "drizzle-orm";
import { type NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { lots, projects } from "@/db/schema";
import { shortLotCode } from "@/data/projects";
import { PROJECT_COOKIE } from "@/lib/project";
import { requirePermission } from "@/lib/session";

export async function GET(request: NextRequest) {
  await requirePermission({ lot: ["view"] });
  const code = request.nextUrl.searchParams.get("lot") ?? "";
  const [row] = code
    ? await db
        .select({ slug: projects.slug })
        .from(lots)
        .innerJoin(projects, eq(projects.id, lots.projectId))
        .where(eq(lots.code, code))
        .limit(1)
    : [];

  const target = new URL("/lots", request.url);
  if (!row?.slug) return NextResponse.redirect(target);
  target.searchParams.set("lot", shortLotCode(code));
  const response = NextResponse.redirect(target);
  // The same cookie the project switcher sets.
  response.cookies.set(PROJECT_COOKIE, row.slug, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", httpOnly: true });
  return response;
}
