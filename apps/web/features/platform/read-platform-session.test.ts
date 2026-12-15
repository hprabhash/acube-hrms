// The web server reads the platform session from the API with the platform cookie only (IMP-130):
// a company session never reaches the platform zone, and the reverse (X-14).
import { describe, expect, it, vi } from "vitest";
import { ApiUnavailableError } from "@/features/session/read-session";
import { PLATFORM_COOKIE, readPlatformSession } from "./read-platform-session";

const API = "http://api.internal:8080";

describe("readPlatformSession", () => {
  it("asks the platform session operation with only the platform cookie", async () => {
    const body = { admin: { id: "a" }, twoStepVerified: true };
    const fetch = vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }));
    expect(await readPlatformSession({ apiOrigin: API, cookie: "tok-1", fetch })).toEqual(body);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://api.internal:8080/api/v1/platform/auth/session");
    expect((init.headers as Record<string, string>).cookie).toBe(`${PLATFORM_COOKIE}=tok-1`);
    expect(PLATFORM_COOKIE).toBe("__Host-acube_platform_session");
  });
  it("is null without a usable cookie or on 401", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 401 }));
    expect(await readPlatformSession({ apiOrigin: API, cookie: undefined, fetch })).toBeNull();
    expect(await readPlatformSession({ apiOrigin: API, cookie: "bad;cookie", fetch })).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    expect(await readPlatformSession({ apiOrigin: API, cookie: "tok", fetch })).toBeNull();
  });
  it("says when the API is unavailable", async () => {
    await expect(readPlatformSession({ apiOrigin: API, cookie: "tok", fetch: vi.fn(async () => new Response(null, { status: 503 })) })).rejects.toBeInstanceOf(ApiUnavailableError);
    await expect(readPlatformSession({ apiOrigin: API, cookie: "tok", fetch: vi.fn(async () => Promise.reject(new Error("x"))) })).rejects.toBeInstanceOf(ApiUnavailableError);
  });
});
