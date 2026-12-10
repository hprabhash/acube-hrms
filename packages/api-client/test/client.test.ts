import { describe, expect, it } from "vitest";
import { createApiClient, isProblem } from "../src/index";

/** A fetch that records each request and answers 200 with an empty JSON object. */
function recorder() {
  const seen: Request[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    seen.push(input instanceof Request ? input : new Request(input, init));
    return new Response("{}", {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  return { seen, fetch: fetch as typeof globalThis.fetch };
}

const projectId = "00000000-0000-7000-8000-0000000000a8";
const body = {
  clientId: "00000000-0000-7000-8000-0000000000a7",
  code: "P1",
  name: "P",
  startDate: "2026-05-01",
};

describe("createApiClient", () => {
  it("defaults to the same-origin /api/v1 base and never sends credentials cross-origin (ADR-007)", async () => {
    const r = recorder();
    const api = createApiClient({
      baseUrl: "https://hrms.test/api/v1",
      fetch: r.fetch,
    });
    await api.GET("/auth/session");
    expect(r.seen[0]?.url).toBe("https://hrms.test/api/v1/auth/session");
    expect(r.seen[0]?.credentials).toBe("same-origin");
  });

  it("sends X-CSRF-Token on every method that changes data", async () => {
    const r = recorder();
    const api = createApiClient({
      baseUrl: "https://hrms.test/api/v1",
      fetch: r.fetch,
      getCsrfToken: () => "csrf-1",
    });
    await api.POST("/projects", { body });
    await api.PATCH("/projects/{projectId}", {
      params: { path: { projectId }, header: { "If-Match": "etag" } },
      body: { status: "on_hold" },
    });
    expect(
      r.seen.map((q) => [q.method, q.headers.get("X-CSRF-Token")]),
    ).toEqual([
      ["POST", "csrf-1"],
      ["PATCH", "csrf-1"],
    ]);
  });

  it("sends X-CSRF-Token on DELETE too", async () => {
    const r = recorder();
    const api = createApiClient({
      baseUrl: "https://hrms.test/api/v1",
      fetch: r.fetch,
      getCsrfToken: () => "csrf-1",
    });
    await api.DELETE("/me/sessions/{sessionId}", {
      params: { path: { sessionId: projectId } },
    });
    expect([r.seen[0]?.method, r.seen[0]?.headers.get("X-CSRF-Token")]).toEqual(
      ["DELETE", "csrf-1"],
    );
  });

  it("never sends the token on safe methods", async () => {
    const r = recorder();
    const api = createApiClient({
      baseUrl: "https://hrms.test/api/v1",
      fetch: r.fetch,
      getCsrfToken: () => "csrf-1",
    });
    await api.GET("/auth/session");
    expect(r.seen[0]?.headers.has("X-CSRF-Token")).toBe(false);
  });

  it.each([undefined, ""])(
    "sends no header at all when the token is %j",
    async (token) => {
      const r = recorder();
      const api = createApiClient({
        baseUrl: "https://hrms.test/api/v1",
        fetch: r.fetch,
        getCsrfToken: () => token,
      });
      await api.POST("/projects", { body });
      expect(r.seen[0]?.headers.has("X-CSRF-Token")).toBe(false);
    },
  );

  it("reads the token at request time, so a rotated token is used", async () => {
    const r = recorder();
    let token = "old";
    const api = createApiClient({
      baseUrl: "https://hrms.test/api/v1",
      fetch: r.fetch,
      getCsrfToken: () => token,
    });
    await api.POST("/projects", { body });
    token = "new";
    await api.POST("/projects", { body });
    expect(r.seen.map((q) => q.headers.get("X-CSRF-Token"))).toEqual([
      "old",
      "new",
    ]);
  });
});

describe("isProblem", () => {
  it.each([
    [
      { status: 403, code: "forbidden", requestId: "r1", title: "Forbidden" },
      true,
    ],
    [{ status: 403, code: "forbidden" }, false],
    [{ code: "x", requestId: "r1" }, false],
    [null, false],
    ["problem", false],
    [[], false],
  ])("isProblem(%j) is %s", (value, want) => {
    expect(isProblem(value)).toBe(want);
  });
});
