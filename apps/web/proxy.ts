// Same-origin API (ADR-007): the browser calls /api/v1/* on the web origin and
// this forwards it, cookies and all, to the Go API on the private network
// (ACUBE_API_INTERNAL_URL, read at run time). The API does every check itself:
// Origin, CSRF, session, permissions and tenancy.
import { NextResponse, type NextRequest } from "next/server";
import { apiTarget } from "@/features/session/api-forward";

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
  return NextResponse.rewrite(target);
}

export const config = { matcher: "/api/:path*" };
