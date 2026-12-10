// The current request's session, for Server Components and route handlers.
import { cookies } from "next/headers";
import { readSession, SESSION_COOKIE, type Session } from "./read-session";

/** The API origin reachable from the web server (never sent to the browser). */
function apiOrigin(): string {
  const origin = process.env.ACUBE_API_INTERNAL_URL;
  if (!origin) throw new Error("ACUBE_API_INTERNAL_URL is not set");
  return origin.replace(/\/+$/, "");
}

export async function currentSession(): Promise<Session | null> {
  const jar = await cookies();
  return readSession({
    apiOrigin: apiOrigin(),
    cookie: jar.get(SESSION_COOKIE)?.value,
  });
}
