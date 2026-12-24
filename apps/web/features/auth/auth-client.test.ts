// The browser side of sign-in, two-step, password reset and sign-out (AUTH-004,
// AUTH-009, AUTH-011). Every call goes to the same-origin API; each answer maps to
// one outcome the screens render. Refusals stay generic (no account enumeration).
import { describe, expect, it, vi } from "vitest";
import { createApiClient } from "@acube/api-client";
import {
  confirmPasswordReset,
  requestPasswordReset,
  signIn,
  signOut,
  verifyTwoStep,
} from "./auth-client";

type Call = { url: string; method: string; body: unknown; headers: Headers };

function fake(status: number, body?: unknown, headers: Record<string, string> = {}) {
  const calls: Call[] = [];
  const fetch = vi.fn(async (input: Request | string | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(String(input), init);
    const text = await req.text();
    calls.push({
      url: new URL(req.url).pathname,
      method: req.method,
      body: text ? JSON.parse(text) : undefined,
      headers: req.headers,
    });
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: {
        "content-type": status >= 400 ? "application/problem+json" : "application/json",
        ...headers,
      },
    });
  });
  const api = createApiClient({
    baseUrl: "http://web.test/api/v1",
    fetch: fetch as unknown as typeof globalThis.fetch,
    getCsrfToken: () => "csrf-1",
  });
  return { api, calls };
}

const problem = (status: number, code: string, extra = {}) => ({
  type: `/problems/${code}`,
  title: code,
  status,
  code,
  ...extra,
});

describe("signIn", () => {
  it("sends the identifier, password and keep-signed-in choice, and reports a session", async () => {
    const { api, calls } = fake(200, { outcome: "signed_in", session: {} });
    expect(await signIn(api, { identifier: "ATS-000001", password: "pw", keepSignedIn: true })).toEqual({
      kind: "signed_in",
    });
    expect(calls[0]).toMatchObject({
      url: "/api/v1/auth/sign-in",
      method: "POST",
      body: { identifier: "ATS-000001", password: "pw", keepSignedIn: true },
    });
  });

  it("reports a two-step challenge with its methods and expiry", async () => {
    const { api } = fake(200, {
      outcome: "two_step_required",
      methods: ["totp", "recovery_code"],
      expiresAt: "2026-12-10T10:05:00Z",
    });
    expect(await signIn(api, { identifier: "a@b.example", password: "pw", keepSignedIn: false })).toEqual({
      kind: "two_step",
      methods: ["totp", "recovery_code"],
      expiresAt: "2026-12-10T10:05:00Z",
    });
  });

  it("maps every refusal to one generic outcome", async () => {
    const { api } = fake(401, problem(401, "invalid_credentials"));
    expect(await signIn(api, { identifier: "x@y.example", password: "pw", keepSignedIn: false })).toEqual({
      kind: "invalid",
    });
  });

  it("says when the company's IP allow-list refuses the address (D-52)", async () => {
    const { api } = fake(403, problem(403, "network_not_allowed"));
    expect(await signIn(api, { identifier: "x@y.example", password: "pw", keepSignedIn: false })).toEqual({ kind: "network" });
    expect(await verifyTwoStep(fake(403, problem(403, "network_not_allowed")).api, { method: "totp", code: "000000", trustDevice: false })).toEqual({ kind: "network" });
    expect((await signIn(fake(403, problem(403, "forbidden")).api, { identifier: "x@y.example", password: "pw", keepSignedIn: false })).kind).toBe("error");
  });

  it("reports a limit with the wait from Retry-After, rounded up to minutes", async () => {
    const { api } = fake(429, problem(429, "rate_limited"), { "retry-after": "61" });
    expect(await signIn(api, { identifier: "x@y.example", password: "pw", keepSignedIn: false })).toEqual({
      kind: "limited",
      minutes: 2,
    });
  });

  it("treats anything else, including a network failure, as an error", async () => {
    const { api } = fake(500, problem(500, "internal_error"));
    expect((await signIn(api, { identifier: "x@y.example", password: "pw", keepSignedIn: false })).kind).toBe("error");
    const broken = createApiClient({
      baseUrl: "http://web.test/api/v1",
      fetch: (async () => {
        throw new TypeError("offline");
      }) as unknown as typeof globalThis.fetch,
    });
    expect((await signIn(broken, { identifier: "x@y.example", password: "pw", keepSignedIn: false })).kind).toBe("error");
  });
});

describe("verifyTwoStep", () => {
  it("sends an authenticator code with the trust choice", async () => {
    const { api, calls } = fake(200, { outcome: "signed_in", session: {} });
    expect(await verifyTwoStep(api, { method: "totp", code: "123456", trustDevice: true })).toEqual({ kind: "signed_in" });
    expect(calls[0]).toMatchObject({
      url: "/api/v1/auth/sign-in/two-step",
      body: { method: "totp", otp: "123456", trustDevice: true },
    });
  });

  it("sends a recovery code in its own field", async () => {
    const { api, calls } = fake(200, { outcome: "signed_in", session: {} });
    await verifyTwoStep(api, { method: "recovery_code", code: " abcd1234abcd1234 ", trustDevice: false });
    expect(calls[0]?.body).toEqual({ method: "recovery_code", recoveryCode: "abcd1234abcd1234", trustDevice: false });
  });

  it("maps a refusal to invalid and a lock to limited", async () => {
    expect(await verifyTwoStep(fake(401, problem(401, "invalid_credentials")).api, { method: "totp", code: "000000", trustDevice: false })).toEqual({ kind: "invalid" });
    expect(await verifyTwoStep(fake(429, problem(429, "two_step_locked"), { "retry-after": "900" }).api, { method: "totp", code: "000000", trustDevice: false })).toEqual({ kind: "limited", minutes: 15 });
  });
});

describe("requestPasswordReset", () => {
  it("reports the same outcome whether or not an account exists", async () => {
    const { api, calls } = fake(202);
    expect(await requestPasswordReset(api, " ATS-000087 ")).toEqual({ kind: "sent" });
    expect(calls[0]).toMatchObject({ url: "/api/v1/auth/password-reset", body: { identifier: "ATS-000087" } });
  });

  it("reports a limit with its wait (the limit applies with or without an account)", async () => {
    expect(await requestPasswordReset(fake(429, problem(429, "rate_limited"), { "retry-after": "1800" }).api, "a@b.example")).toEqual({ kind: "limited", minutes: 30 });
  });

  it("reports an error only when the request itself failed", async () => {
    expect((await requestPasswordReset(fake(500, problem(500, "internal_error")).api, "a@b.example")).kind).toBe("error");
  });
});

describe("confirmPasswordReset", () => {
  it("sets the password from the token", async () => {
    const { api, calls } = fake(204);
    expect(await confirmPasswordReset(api, "t".repeat(64), "A-New-Password-1")).toEqual({ kind: "done" });
    expect(calls[0]).toMatchObject({
      url: "/api/v1/auth/password-reset/confirm",
      body: { token: "t".repeat(64), newPassword: "A-New-Password-1" },
    });
  });

  it("tells a dead link from a password the rules refuse", async () => {
    const dead = fake(422, problem(422, "validation_failed", { errors: [{ pointer: "/token", code: "invalid", message: "x" }] }));
    expect(await confirmPasswordReset(dead.api, "t".repeat(64), "A-New-Password-1")).toEqual({ kind: "link_unusable" });
    const weak = fake(422, problem(422, "validation_failed", { errors: [{ pointer: "/newPassword", code: "too_short", message: "x" }] }));
    expect(await confirmPasswordReset(weak.api, "t".repeat(64), "short")).toEqual({ kind: "password_refused", code: "too_short" });
    expect(await confirmPasswordReset(fake(429, problem(429, "rate_limited"), { "retry-after": "30" }).api, "t".repeat(64), "A-New-Password-1")).toEqual({ kind: "limited", minutes: 1 });
  });
});

describe("signOut", () => {
  it("posts with the session's CSRF token and succeeds on 204 or 401", async () => {
    const ok = fake(204);
    expect(await signOut(ok.api)).toBe(true);
    expect(ok.calls[0]?.url).toBe("/api/v1/auth/sign-out");
    expect(ok.calls[0]?.headers.get("x-csrf-token")).toBe("csrf-1");
    expect(await signOut(fake(401, problem(401, "unauthenticated")).api)).toBe(true);
    expect(await signOut(fake(500, problem(500, "internal_error")).api)).toBe(false);
  });
});
