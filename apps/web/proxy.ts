// Same-origin API (ADR-007): the browser calls /api/v1/* on the web origin and
// this forwards it, cookies and all, to the Go API on the private network
// (ACUBE_API_INTERNAL_URL, read at run time). The API does every check itself:
// Origin, CSRF, session, permissions and tenancy. Each zone's calls carry only
// that zone's session cookie (IMP-130): a platform call never carries a company
// session, and a company call never the platform one.
import { NextResponse, type NextRequest } from "next/server";
import { apiTarget, zoneCookies } from "@/features/session/api-forward";

export function proxy(request: NextRequest) {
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

export const config = { matcher: "/api/:path*" };
