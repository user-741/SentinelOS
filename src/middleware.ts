import { NextResponse, type NextRequest } from "next/server";
import { hostAllowed } from "@/lib/host-check";

/**
 * Cheap edge gate: unauthenticated browsers are sent to /login.
 * The real session check (hash lookup, expiry, role) happens server-side on every request.
 */
const PUBLIC = ["/portal/login", "/portal/welcome", "/api/portal/welcome", "/login", "/setup", "/api/setup", "/api/auth/login", "/api/agent", "/api/v1", "/agent", "/api/health", "/manifest.webmanifest", "/sw.js", "/offline.html", "/icons"];

export function middleware(req: NextRequest) {
  if (!hostAllowed(req.headers.get("host"))) return new NextResponse("Unknown host", { status: 421 });
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(p + "/"))) return NextResponse.next();
  if (!req.cookies.get("sentinel_session")) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    const url = req.nextUrl.clone();
    url.pathname = pathname === "/portal" || pathname.startsWith("/portal/") ? "/portal/login" : "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
