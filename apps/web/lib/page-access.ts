// Server-side helpers for app pages: the session, its permission codes, and the business
// date in the organisation's time zone. The menu and these checks are conveniences; the
// API checks every call (RBAC-004).
import { signedInSession } from "@/features/session/session";
import type { Session } from "@/features/session/read-session";
import { sessionChecks } from "@/lib/grant-scope";

/** `can`: the code in any scope; `canAll`: for every branch, which some writes need. */
export async function pageSession(): Promise<{ session: Session; can: (...codes: string[]) => boolean; canAll: (...codes: string[]) => boolean }> {
  const session = await signedInSession();
  return { session, ...sessionChecks(session.permissions) };
}

/** Today as YYYY-MM-DD in a time zone. */
export function businessDate(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
