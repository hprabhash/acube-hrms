// The browser side of Google sign-in (IMP-149; AUTH-002): whether the server offers Google, the
// caller's Google link, starting a link after re-authentication, and unlinking. Each answer maps
// to one outcome the screen renders.
import { describe, expect, it, vi } from "vitest";
import { createApiClient } from "@acube/api-client";
import { getMyGoogleIdentity, getSignInMethods, startGoogleLink, unlinkGoogle } from "./google-client";

type Call = { url: string; method: string; body: unknown; headers: Headers };

function fake(status: number, body?: unknown) {
  const calls: Call[] = [];
  const fetch = vi.fn(async (input: Request | string | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(String(input), init);
    const text = await req.text();
    calls.push({ url: new URL(req.url).pathname, method: req.method, body: text ? JSON.parse(text) : undefined, headers: req.headers });
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" },
    });
  });
  const api = createApiClient({ baseUrl: "http://web.test/api/v1", fetch: fetch as unknown as typeof globalThis.fetch, getCsrfToken: () => "csrf-1" });
  return { api, calls };
}

describe("getSignInMethods", () => {
  it("says whether Google is offered, and treats any failure as not offered", async () => {
    expect(await getSignInMethods(fake(200, { google: true }).api)).toEqual({ google: true });
    expect(await getSignInMethods(fake(200, { google: false }).api)).toEqual({ google: false });
    expect(await getSignInMethods(fake(429, { title: "Too many" }).api)).toEqual({ google: false });
    expect(await getSignInMethods(fake(500).api)).toEqual({ google: false });
  });
});

describe("getMyGoogleIdentity", () => {
  it("returns the link and maps the shared answers", async () => {
    const link = { linked: true, emailAtLink: "asha@tenant-a.example", linkedAt: "2026-12-16T08:00:00Z", available: true, hasPassword: true };
    const { api, calls } = fake(200, link);
    expect(await getMyGoogleIdentity(api)).toEqual({ kind: "ok", identity: link });
    expect(calls[0]).toMatchObject({ url: "/api/v1/me/google-identity", method: "GET" });
    expect(await getMyGoogleIdentity(fake(401).api)).toEqual({ kind: "signed_out" });
  });
});

describe("startGoogleLink", () => {
  it("re-authenticates and returns where to go", async () => {
    const { api, calls } = fake(200, { redirectUrl: "https://accounts.google.com/o/oauth2/v2/auth?x=1" });
    expect(await startGoogleLink(api, { method: "password", currentPassword: "pw-1" })).toEqual({
      kind: "redirect",
      url: "https://accounts.google.com/o/oauth2/v2/auth?x=1",
    });
    expect(calls[0]).toMatchObject({ url: "/api/v1/me/google-identity/link", method: "POST", body: { method: "password", currentPassword: "pw-1" } });
    expect(calls[0]?.headers.get("X-CSRF-Token")).toBe("csrf-1");
  });
  it("sends an authenticator code without spaces", async () => {
    const { api, calls } = fake(200, { redirectUrl: "https://accounts.google.com/x" });
    await startGoogleLink(api, { method: "totp", otp: "123 456" });
    expect(calls[0]?.body).toEqual({ method: "totp", otp: "123456" });
  });
  it("maps refusals", async () => {
    const pw = { method: "password" as const, currentPassword: "x" };
    expect(await startGoogleLink(fake(422, { errors: [{ pointer: "/currentPassword" }] }).api, pw)).toEqual({ kind: "wrong_credential" });
    expect(await startGoogleLink(fake(409, { code: "already_linked" }).api, pw)).toEqual({ kind: "already_linked" });
    expect(await startGoogleLink(fake(409, { code: "google_unavailable" }).api, pw)).toEqual({ kind: "unavailable" });
    expect(await startGoogleLink(fake(401).api, pw)).toEqual({ kind: "signed_out" });
  });
  it("never follows a redirect that is not https", async () => {
    expect(await startGoogleLink(fake(200, { redirectUrl: "javascript:alert(1)" }).api, { method: "password", currentPassword: "x" })).toEqual({ kind: "error" });
  });
});

describe("unlinkGoogle", () => {
  it("unlinks with re-authentication", async () => {
    const { api, calls } = fake(204);
    expect(await unlinkGoogle(api, { method: "password", currentPassword: "pw-1" })).toEqual({ kind: "done" });
    expect(calls[0]).toMatchObject({ url: "/api/v1/me/google-identity", method: "DELETE", body: { method: "password", currentPassword: "pw-1" } });
  });
  it("maps refusals", async () => {
    const pw = { method: "password" as const, currentPassword: "x" };
    expect(await unlinkGoogle(fake(422, { errors: [{ pointer: "/currentPassword" }] }).api, pw)).toEqual({ kind: "wrong_credential" });
    expect(await unlinkGoogle(fake(409, { code: "last_sign_in_method" }).api, pw)).toEqual({ kind: "last_method" });
    expect(await unlinkGoogle(fake(409, { code: "not_linked" }).api, pw)).toEqual({ kind: "not_linked" });
    expect(await unlinkGoogle(fake(429, {}).api, pw)).toMatchObject({ kind: "limited" });
  });
});
