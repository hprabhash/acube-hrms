// Two jobs, one proxy (Next.js 16 allows one):
// 1. Same-origin API (ADR-007): the browser calls /api/v1/* on the web origin and this forwards it,
//    cookies and all, to the Go API on the private network (ACUBE_API_INTERNAL_URL, read at run
//    time). The API does every check itself: Origin, CSRF, session, permissions and tenancy. Each
//    zone's calls carry only that zone's session cookie (IMP-130): a platform call never carries a
//    company session, and a company call never the platform one.
// 2. Every page gets the security headers of SECURITY_CONTROLS section 13 (Z-57), with a fresh CSP
//    nonce that the render reads from the request (x-nonce) and Next.js puts on its scripts.
import { NextResponse, type NextRequest } from "next/server";
import { apiTarget, zoneCookies } from "@/features/session/api-forward";
import { contentSecurityPolicy, newNonce, securityHeaders } from "@/features/security/headers";

export function proxy(request: NextRequest) {
  if (request.nextUrl.pathname.startsWith("/api/")) return forwardApi(request);
  const nonce = newNonce();
  const csp = contentSecurityPolicy(nonce, {
    dev: process.env.NODE_ENV === "development",
    storageOrigin: process.env.ACUBE_STORAGE_ORIGIN || undefined,
  });
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("Content-Security-Policy", csp);
  for (const [k, v] of Object.entries(securityHeaders({ production: process.env.NODE_ENV === "production" }))) res.headers.set(k, v);
  return res;
}

function forwardApi(request: NextRequest) {
  const target = apiTarget(
    request.nextUrl.pathname,
    request.nextUrl.search,
    process.env.ACUBE_API_INTERNAL_URL?.replace(/\/+$/, ""),
  );
  // Every other /api path is a 404 here: a route handler added under /api later
  // must be excluded from the matcher first. Without ACUBE_API_INTERNAL_URL
  // every API call is a 404 too, so say why in the server log.
  if (!process.env.ACUBE_API_INTERNAL_URL) console.error("proxy: ACUBE_API_INTERNAL_URL is not set");
  if (!target) return new NextResponse(null, { status: 404 });
  const headers = new Headers(request.headers);
  const cookie = zoneCookies(request.nextUrl.pathname, request.headers.get("cookie"));
  if (cookie) headers.set("cookie", cookie);
  else headers.delete("cookie");
  return NextResponse.rewrite(target, { request: { headers } });
}

export const config = {
  matcher: [
    "/api/:path*",
    // Pages, not static assets or prefetches (which need no policy of their own).
    {
      source: "/((?!api/|_next/static|_next/image|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
