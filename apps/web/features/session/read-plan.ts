// Z-50b (D-33; IMP-360): the company's plan (GET /api/v1/organization/plan) for the shell's banners,
// read on the web server with the tenant session cookie as the session is. Best effort: any answer
// but 200 (no permission, the API down) is no banner, never an error page.
import type { Plan } from "@/features/plan/plan-logic";
import { SESSION_COOKIE } from "./read-session";

const TOKEN = /^[A-Za-z0-9._~-]{1,512}$/;

export async function readPlan({
  apiOrigin,
  cookie,
  fetch = globalThis.fetch,
}: {
  apiOrigin: string;
  cookie: string | undefined;
  fetch?: typeof globalThis.fetch;
}): Promise<Plan | null> {
  if (!cookie || !TOKEN.test(cookie)) return null;
  try {
    const res = await fetch(`${apiOrigin}/api/v1/organization/plan`, {
      method: "GET",
      cache: "no-store",
      headers: { accept: "application/json", cookie: `${SESSION_COOKIE}=${cookie}` },
    });
    return res.status === 200 ? ((await res.json()) as Plan) : null;
  } catch {
    return null;
  }
}
