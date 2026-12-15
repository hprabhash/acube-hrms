// Reading the signed-in session on the server (ADR-007; AUTHENTICATION.md §1).
// The web server forwards only the session cookie to the API and trusts the
// API's answer; it decides nothing about authorization itself.
import { describe, expect, it, vi } from "vitest";
import { ApiUnavailableError, readSession } from "./read-session";

const API = "http://api.internal:8080";
const session = { user: { id: "u" }, permissions: [], csrfToken: "t" };
const respond = (status: number, body?: unknown) =>
  vi.fn(
    async () =>
      new Response(body === undefined ? null : JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      }),
  );

describe("readSession", () => {
  it("returns no session without a session cookie, and asks the API nothing", async () => {
    const f = respond(200, session);
    expect(
      await readSession({ apiOrigin: API, cookie: undefined, fetch: f }),
    ).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });

  it("forwards only the session cookie to GET /api/v1/auth/session, uncached", async () => {
    const f = respond(200, session);
    const got = await readSession({ apiOrigin: API, cookie: "abc", fetch: f });
    expect(got).toEqual(session);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${API}/api/v1/auth/session`);
    expect(init.method).toBe("GET");
    expect(init.cache).toBe("no-store");
    expect(new Headers(init.headers).get("cookie")).toBe(
      "__Host-acube_session=abc",
    );
    expect([...new Headers(init.headers).keys()].sort()).toEqual([
      "accept",
      "cookie",
    ]);
  });

  it("treats 401 as signed out", async () => {
    expect(
      await readSession({
        apiOrigin: API,
        cookie: "abc",
        fetch: respond(401, { code: "unauthenticated" }),
      }),
    ).toBeNull();
  });

  it("fails loudly on any other answer, without echoing the cookie", async () => {
    for (const status of [403, 404, 500, 503]) {
      const err = await readSession({
        apiOrigin: API,
        cookie: "secret-token",
        fetch: respond(status, {}),
      }).catch((e: Error) => e);
      expect(err).toBeInstanceOf(Error);
      expect(String((err as Error).message)).toContain(String(status));
      expect(String((err as Error).message)).not.toContain("secret-token");
    }
  });

  // IMP-127: the signed-in layout sends these to /unavailable instead of the 500 page.
  it("names a 503, or an API it cannot reach, as unavailable, without echoing the cookie", async () => {
    const down = await readSession({ apiOrigin: API, cookie: "secret-token", fetch: respond(503, {}) }).catch((e: Error) => e);
    expect(down).toBeInstanceOf(ApiUnavailableError);
    const unreachable = await readSession({
      apiOrigin: API,
      cookie: "secret-token",
      fetch: vi.fn(async () => {
        throw new TypeError("fetch failed: connect ECONNREFUSED secret-token");
      }),
    }).catch((e: Error) => e);
    expect(unreachable).toBeInstanceOf(ApiUnavailableError);
    expect(String((unreachable as Error).message)).not.toContain("secret-token");
    for (const status of [403, 500]) {
      const other = await readSession({ apiOrigin: API, cookie: "abc", fetch: respond(status, {}) }).catch((e: Error) => e);
      expect(other).not.toBeInstanceOf(ApiUnavailableError);
    }
  });

  it("refuses a cookie value that could inject another header or cookie", async () => {
    const f = respond(200, session);
    for (const bad of ["a;b=c", "a\r\nx: y", "a b", ""])
      expect(
        await readSession({ apiOrigin: API, cookie: bad, fetch: f }),
      ).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });
});
