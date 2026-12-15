// Reads the platform session from the API (GET /api/v1/platform/auth/session) with the platform
// cookie only (IMP-130; X-14, ADR-008). Pure, so it is testable; platform-session.ts wires it to
// the request. A company session is never sent here, and the company zone never sends this one.
import type { Schemas } from "@acube/api-client";
import { ApiUnavailableError } from "@/features/session/read-session";

export type PlatformSession = Schemas["PlatformSession"];

export const PLATFORM_COOKIE = "__Host-acube_platform_session";
// Session tokens are URL-safe; anything else could smuggle a header or cookie.
const TOKEN = /^[A-Za-z0-9._~-]{1,512}$/;

export async function readPlatformSession({
  apiOrigin,
  cookie,
  fetch = globalThis.fetch,
}: {
  apiOrigin: string;
  cookie: string | undefined;
  fetch?: typeof globalThis.fetch;
}): Promise<PlatformSession | null> {
  if (!cookie || !TOKEN.test(cookie)) return null;
  let res: Response;
  try {
    res = await fetch(`${apiOrigin}/api/v1/platform/auth/session`, {
      method: "GET",
      cache: "no-store",
      headers: { accept: "application/json", cookie: `${PLATFORM_COOKIE}=${cookie}` },
    });
  } catch {
    throw new ApiUnavailableError("no connection");
  }
  if (res.status === 401) return null;
  if (res.status === 503) throw new ApiUnavailableError("status 503");
  if (res.status !== 200) throw new Error(`platform session lookup failed with status ${res.status}`);
  return (await res.json()) as PlatformSession;
}
