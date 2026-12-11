// Server-side helpers for app pages: the session, its permission codes, and the business
// date in the organisation's time zone. The menu and these checks are conveniences; the
// API checks every call (RBAC-004).
import { redirect } from "next/navigation";
import { currentSession } from "@/features/session/session";
import type { Session } from "@/features/session/read-session";

export async function pageSession(): Promise<{ session: Session; can: (...codes: string[]) => boolean }> {
  const session = await currentSession();
  if (!session) redirect("/sign-in");
  const codes = new Set(session.permissions.map((p) => p.code));
  return { session, can: (...c) => c.some((x) => codes.has(x)) };
}

/** Today as YYYY-MM-DD in a time zone. */
export function businessDate(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
