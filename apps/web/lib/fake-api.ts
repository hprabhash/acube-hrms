// A typed API client over a fake fetch, for tests: records each call and answers with one
// status and body.
import { vi } from "vitest";
import { createApiClient } from "@acube/api-client";

export type Call = { url: string; search: string; method: string; body: unknown; headers: Headers };

export function fakeApi(status: number, body?: unknown, headers: Record<string, string> = {}) {
  const calls: Call[] = [];
  const fetch = vi.fn(async (input: Request | string | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(String(input), init);
    const text = await req.text();
    const u = new URL(req.url);
    calls.push({ url: u.pathname, search: u.search, method: req.method, body: text ? JSON.parse(text) : undefined, headers: req.headers });
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json", ...headers },
    });
  });
  const api = createApiClient({
    baseUrl: "http://web.test/api/v1",
    fetch: fetch as unknown as typeof globalThis.fetch,
    getCsrfToken: () => "csrf-1",
  });
  return { api, calls };
}

export type Reply = [status: number, body?: unknown, headers?: Record<string, string>];

/** A client whose fake fetch asks `route` for each answer, given the call. */
export function routedApi(route: (c: Call) => Reply | Promise<Reply>) {
  const calls: Call[] = [];
  const fetch = vi.fn(async (input: Request | string | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(String(input), init);
    const text = await req.text();
    const u = new URL(req.url);
    const c: Call = { url: u.pathname.replace(/^\/api\/v1/, ""), search: u.search, method: req.method, body: text ? JSON.parse(text) : undefined, headers: req.headers };
    calls.push(c);
    const [status, body, headers = {}] = await route(c);
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json", ...headers },
    });
  });
  const api = createApiClient({
    baseUrl: "http://web.test/api/v1",
    fetch: fetch as unknown as typeof globalThis.fetch,
    getCsrfToken: () => "csrf-1",
  });
  return { api, calls };
}
