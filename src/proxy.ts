// Runs before every page request. Sends visitors without a login cookie to /login.
//
// This is only a quick first check (it doesn't hit the database). Every page and
// action still checks the real session with requireUser() / requirePermission().
//
// It doesn't send cookie holders away from /login: a cookie can outlive its session
// (signed out by an admin, deactivated, expired), and bouncing those visitors between
// /login and the app would loop forever. The login page checks the real session instead.
import { getSessionCookie } from "better-auth/cookies";
import { type NextRequest, NextResponse } from "next/server";

// The home-screen manifest is fetched without a login, before anyone signs in.
// "/" is the public landing page (it sends signed-in visitors on into the app).
const PUBLIC_PATHS = ["/login", "/manifest.webmanifest"];
const PUBLIC_EXACT = ["/"];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isPublic = PUBLIC_EXACT.includes(pathname) || PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const hasSession = Boolean(getSessionCookie(request));

  if (!hasSession && !isPublic) {
    const url = new URL("/login", request.url);
    if (pathname !== "/") url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  // Skip API routes, Next.js internals, and static files.
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|ico|webp)$).*)"],
};
