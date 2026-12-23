// The current request's session, for Server Components and route handlers.
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Plan } from "@/features/plan/plan-logic";
import { readPlan } from "./read-plan";
import { ApiUnavailableError, readSession, SESSION_COOKIE, type Session } from "./read-session";

/** The API origin reachable from the web server (never sent to the browser). */
function apiOrigin(): string {
  const origin = process.env.ACUBE_API_INTERNAL_URL;
  if (!origin) throw new Error("ACUBE_API_INTERNAL_URL is not set");
  return origin.replace(/\/+$/, "");
}

/** Z-50b: the company's plan for the shell's banners; null when not allowed or not reachable. */
export async function currentPlan(): Promise<Plan | null> {
  const jar = await cookies();
  return readPlan({ apiOrigin: apiOrigin(), cookie: jar.get(SESSION_COOKIE)?.value });
}

export async function currentSession(): Promise<Session | null> {
  const jar = await cookies();
  return readSession({
    apiOrigin: apiOrigin(),
    cookie: jar.get(SESSION_COOKIE)?.value,
  });
}

/**
 * The session for a signed-in page: sign-in without one, and /unavailable when the API
 * answers 503 or cannot be reached, instead of the 500 page (IMP-127).
 */
export async function signedInSession(): Promise<Session> {
  let session: Session | null = null;
  let unavailable = false;
  try {
    session = await currentSession();
  } catch (e) {
    if (!(e instanceof ApiUnavailableError)) throw e;
    unavailable = true;
  }
  // redirect() throws, so it stays outside the try.
  if (unavailable) redirect("/unavailable");
  if (!session) redirect("/sign-in");
  return session;
}