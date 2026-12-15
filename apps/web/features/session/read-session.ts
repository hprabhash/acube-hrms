// Reads the signed-in session from the API (GET /api/v1/auth/session). The web
// server forwards only the tenant session cookie and trusts the API's answer:
// menus come from Session.permissions, and every API call checks again
// (RBAC-004). Pure, so it is testable; features/session/session.ts wires it to
// the request.
import type { Schemas } from "@acube/api-client";

export type Session = Schemas["Session"];

export const SESSION_COOKIE = "__Host-acube_session";
// Session tokens are URL-safe; anything else could smuggle a header or cookie.
const TOKEN = /^[A-Za-z0-9._~-]{1,512}$/;

export interface ReadSessionOptions {
  apiOrigin: string;
  cookie: string | undefined;
  fetch?: typeof globalThis.fetch;
}

/**
 * The API answered 503 or could not be reached: the signed-in layout sends the browser to
 * /unavailable instead of the 500 page (IMP-127). The message never carries the cookie.
 */
export class ApiUnavailableError extends Error {
  constructor(detail: string) {
    super(`session lookup unavailable: ${detail}`);
    this.name = "ApiUnavailableError";
  }
}

/** The session, null when signed out; throws on any unexpected answer. */
export async function readSession({
  apiOrigin,
  cookie,
  fetch = globalThis.fetch,
}: ReadSessionOptions): Promise<Session | null> {
  if (!cookie || !TOKEN.test(cookie)) return null;
  let res: Response;
  try {
    res = await fetch(`${apiOrigin}/api/v1/auth/session`, {
      method: "GET",
      cache: "no-store",
      headers: {
        accept: "application/json",
        cookie: `${SESSION_COOKIE}=${cookie}`,
      },
    });
  } catch {
    // A connection failure; its text can name hosts, so only the kind is kept.
    throw new ApiUnavailableError("no connection");
  }
  if (res.status === 401) return null;
  if (res.status === 503) throw new ApiUnavailableError("status 503");
  if (res.status !== 200)
    throw new Error(`session lookup failed with status ${res.status}`);
  return (await res.json()) as Session;
}
