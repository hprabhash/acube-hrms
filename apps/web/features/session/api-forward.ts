// Maps a same-origin /api/v1/* request to the Go API (ADR-007). Pure, so it is
// testable; proxy.ts applies it to each request.
const PREFIX = "/api/v1/";
// The local storage adapter's pre-signed URLs (development and tests; IMP-119). The signature in
// each URL is its authorization; production storage is reached directly, not through here.
const STORAGE = "/api/storage/local";

/** The API URL for a request path, or null when it must not be forwarded. */
export function apiTarget(
  pathname: string,
  search: string,
  apiOrigin: string | undefined,
): URL | null {
  if (!apiOrigin || !(pathname.startsWith(PREFIX) || pathname === STORAGE)) return null;
  const base = new URL(apiOrigin);
  const target = new URL(base.origin);
  target.pathname = pathname; // a path only: it cannot change the host
  target.search = search;
  return target.host === base.host ? target : null;
}

// IMP-130: the browser may hold a company session and a platform session at once (both __Host-,
// path /). Each zone's API calls carry only that zone's session cookie (X-14, ADR-008): the
// platform's never reach a company operation, nor the reverse. The API also reads only its own.
const PLATFORM_PREFIX = "/api/v1/platform/";
const TENANT_SESSION = "__Host-acube_session";
const PLATFORM_SESSION = "__Host-acube_platform_session";

/** The Cookie header to forward for a request path: the other zone's session cookie removed. */
export function zoneCookies(pathname: string, cookie: string | null | undefined): string {
  if (!cookie) return "";
  const drop = pathname.startsWith(PLATFORM_PREFIX) ? TENANT_SESSION : PLATFORM_SESSION;
  return cookie
    .split(";")
    .map((c) => c.trim())
    .filter((c) => c && c.split("=", 1)[0]!.trim() !== drop)
    .join("; ");
}
