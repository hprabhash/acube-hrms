// signedInSession (IMP-127): a signed-in page goes to sign-in without a session, and to
// /unavailable when the API answers 503 or cannot be reached; any other failure still throws.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "abc" }) }) }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));

import { signedInSession } from "./session";

const respond = (status: number, body?: unknown) =>
  vi.fn(async () => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

beforeEach(() => vi.stubEnv("ACUBE_API_INTERNAL_URL", "http://api.internal:8080"));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("signedInSession", () => {
  it("returns the session", async () => {
    vi.stubGlobal("fetch", respond(200, { user: { id: "u" } }));
    expect(await signedInSession()).toEqual({ user: { id: "u" } });
  });

  it("sends a signed-out visitor to sign-in", async () => {
    vi.stubGlobal("fetch", respond(401, {}));
    await expect(signedInSession()).rejects.toThrow("REDIRECT /sign-in");
  });

  it("sends the browser to /unavailable on a 503 or an unreachable API", async () => {
    vi.stubGlobal("fetch", respond(503, {}));
    await expect(signedInSession()).rejects.toThrow("REDIRECT /unavailable");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    await expect(signedInSession()).rejects.toThrow("REDIRECT /unavailable");
  });

  it("lets any other failure reach the error page", async () => {
    vi.stubGlobal("fetch", respond(500, {}));
    await expect(signedInSession()).rejects.toThrow("session lookup failed with status 500");
  });
});
