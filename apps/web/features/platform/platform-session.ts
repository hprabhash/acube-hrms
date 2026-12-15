// The request's platform session, for the platform zone's Server Components (IMP-130).
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ApiUnavailableError } from "@/features/session/read-session";
import { PLATFORM_COOKIE, readPlatformSession, type PlatformSession } from "./read-platform-session";

function apiOrigin(): string {
  const origin = process.env.ACUBE_API_INTERNAL_URL;
  if (!origin) throw new Error("ACUBE_API_INTERNAL_URL is not set");
  return origin.replace(/\/+$/, "");
}

export async function currentPlatformSession(): Promise<PlatformSession | null> {
  const jar = await cookies();
  return readPlatformSession({ apiOrigin: apiOrigin(), cookie: jar.get(PLATFORM_COOKIE)?.value });
}

/**
 * The verified platform session for a platform page: the platform sign-in without one (or while
 * two-step is not done), and /unavailable when the API answers 503 or cannot be reached.
 */
export async function verifiedPlatformSession(): Promise<PlatformSession> {
  let session: PlatformSession | null = null;
  let unavailable = false;
  try {
    session = await currentPlatformSession();
  } catch (e) {
    if (!(e instanceof ApiUnavailableError)) throw e;
    unavailable = true;
  }
  if (unavailable) redirect("/unavailable");
  if (!session || !session.twoStepVerified) redirect("/platform/sign-in");
  return session;
}
