// The browser side of My profile · Security (01-11-c1): my sessions, trusted
// browsers, password change and two-step settings (AUTH-011, AUTH-014). Each
// API answer maps to one outcome the screen renders; secrets in answers
// (recovery codes, the enrolment key) are returned once and never logged.
import { describe, expect, it, vi } from "vitest";
import { createApiClient } from "@acube/api-client";
import {
  changeMyPassword,
  confirmTotp,
  forgetTrustedDevice,
  listMySessions,
  listMyTrustedDevices,
  regenerateRecoveryCodes,
  removeTotp,
  revokeMySession,
  startTotp,
} from "./security-client";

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

function broken() {
  const api = createApiClient({
    baseUrl: "http://web.test/api/v1",
    fetch: (async () => {
      throw new TypeError("network down");
    }) as unknown as typeof globalThis.fetch,
    getCsrfToken: () => "csrf-1",
  });
  return api;
}

const problem = (status: number, code: string, extra = {}) => ({
  type: `/problems/${code}`,
  title: code,
  status,
  code,
  ...extra,
});
const validation = (pointer: string, code = "invalid") =>
  problem(422, "validation_failed", { errors: [{ pointer, code, message: "x" }] });

const SESSION = {
  id: "00000000-0000-7000-8000-0000000000a6",
  createdAt: "2026-12-06T04:00:00Z",
  lastSeenAt: "2026-12-06T07:55:00Z",
  keepSignedIn: false,
  current: true,
  userAgent: "Mozilla/5.0",
};
const DEVICE = {
  id: "00000000-0000-7000-8000-0000000000c1",
  createdAt: "2026-12-01T04:00:00Z",
  expiresAt: "2026-12-31T04:00:00Z",
};

// Every call shares these answers: a gone session, a limit, a failure.
const shared: [string, (api: ReturnType<typeof fake>["api"]) => Promise<unknown>][] = [
  ["listMySessions", (api) => listMySessions(api)],
  ["revokeMySession", (api) => revokeMySession(api, SESSION.id)],
  ["listMyTrustedDevices", (api) => listMyTrustedDevices(api)],
  ["forgetTrustedDevice", (api) => forgetTrustedDevice(api, DEVICE.id)],
  ["changeMyPassword", (api) => changeMyPassword(api, { currentPassword: "a", newPassword: "b" })],
  ["startTotp", (api) => startTotp(api)],
  ["confirmTotp", (api) => confirmTotp(api, "123456")],
  ["regenerateRecoveryCodes", (api) => regenerateRecoveryCodes(api)],
  ["removeTotp", (api) => removeTotp(api, { method: "password", currentPassword: "a" })],
];

describe.each(shared)("%s", (_, call) => {
  it("reports a signed-out session on 401", async () => {
    expect(await call(fake(401, problem(401, "unauthenticated")).api)).toEqual({ kind: "signed_out" });
  });
  it("reports the wait from Retry-After on 429, in whole minutes", async () => {
    expect(await call(fake(429, problem(429, "rate_limited"), { "retry-after": "61" }).api)).toEqual({
      kind: "limited",
      minutes: 2,
    });
  });
  it("reports an error for a server failure or a network failure", async () => {
    expect(await call(fake(500, problem(500, "internal")).api)).toEqual({ kind: "error" });
    expect(await call(broken())).toEqual({ kind: "error" });
  });
});

describe("sessions", () => {
  it("lists my sessions", async () => {
    const { api, calls } = fake(200, { data: [SESSION] });
    expect(await listMySessions(api)).toEqual({ kind: "ok", sessions: [SESSION] });
    expect(calls[0]).toMatchObject({ url: "/api/v1/me/sessions", method: "GET" });
  });
  it("signs out one session with the CSRF token", async () => {
    const { api, calls } = fake(204);
    expect(await revokeMySession(api, SESSION.id)).toEqual({ kind: "done" });
    expect(calls[0]).toMatchObject({ url: `/api/v1/me/sessions/${SESSION.id}`, method: "DELETE" });
    expect(calls[0]?.headers.get("x-csrf-token")).toBe("csrf-1");
  });
  it("reports a session that is already gone", async () => {
    expect(await revokeMySession(fake(404, problem(404, "not_found")).api, SESSION.id)).toEqual({ kind: "gone" });
  });
});

describe("trusted browsers", () => {
  it("lists my trusted browsers", async () => {
    const { api, calls } = fake(200, { data: [DEVICE] });
    expect(await listMyTrustedDevices(api)).toEqual({ kind: "ok", devices: [DEVICE] });
    expect(calls[0]).toMatchObject({ url: "/api/v1/me/trusted-devices", method: "GET" });
  });
  it("forgets one, or reports it gone", async () => {
    const { api, calls } = fake(204);
    expect(await forgetTrustedDevice(api, DEVICE.id)).toEqual({ kind: "done" });
    expect(calls[0]).toMatchObject({ url: `/api/v1/me/trusted-devices/${DEVICE.id}`, method: "DELETE" });
    expect(await forgetTrustedDevice(fake(404, problem(404, "not_found")).api, DEVICE.id)).toEqual({ kind: "gone" });
  });
});

describe("changeMyPassword", () => {
  it("sends both passwords and reports success", async () => {
    const { api, calls } = fake(204);
    expect(await changeMyPassword(api, { currentPassword: "old pw", newPassword: "new pw" })).toEqual({
      kind: "done",
    });
    expect(calls[0]).toMatchObject({
      url: "/api/v1/me/password",
      method: "PUT",
      body: { currentPassword: "old pw", newPassword: "new pw" },
    });
  });
  it("tells a wrong current password from a refused new one", async () => {
    expect(await changeMyPassword(fake(422, validation("/currentPassword")).api, { currentPassword: "a", newPassword: "b" })).toEqual({
      kind: "wrong_current",
    });
    for (const code of ["too_short", "too_long", "invalid", "not_allowed"] as const)
      expect(
        await changeMyPassword(fake(422, validation("/newPassword", code)).api, { currentPassword: "a", newPassword: "b" }),
      ).toEqual({ kind: "password_refused", code });
  });
  it("treats an unknown 422 as an error", async () => {
    expect(await changeMyPassword(fake(422, validation("/other")).api, { currentPassword: "a", newPassword: "b" })).toEqual({
      kind: "error",
    });
  });
});

describe("two-step enrolment", () => {
  it("starts enrolment and returns the key once", async () => {
    const body = { secret: "JBSWY3DPEHPK3PXP", otpauthUri: "otpauth://totp/x?secret=JBSWY3DPEHPK3PXP" };
    const { api, calls } = fake(200, body);
    expect(await startTotp(api)).toEqual({ kind: "started", ...body });
    expect(calls[0]).toMatchObject({ url: "/api/v1/me/two-step/totp", method: "POST" });
  });
  it("reports two-step already on", async () => {
    expect(await startTotp(fake(409, problem(409, "two_step_already_enabled")).api)).toEqual({ kind: "already_on" });
  });
  it("asks for the password again (D-04)", async () => {
    expect(await startTotp(fake(403, problem(403, "reauth_required")).api)).toEqual({ kind: "needs_password" });
  });
  it("sends the current password when given, and reports a wrong one", async () => {
    const { api, calls } = fake(422, {
      ...problem(422, "validation_failed"),
      errors: [{ pointer: "/currentPassword", code: "invalid", message: "wrong" }],
    });
    expect(await startTotp(api, "my-password")).toEqual({ kind: "wrong_password" });
    expect(calls[0]?.body).toEqual({ currentPassword: "my-password" });
  });
  it("asks a person without a password to sign in again (D-04)", async () => {
    expect(await startTotp(fake(403, problem(403, "sign_in_again_required")).api)).toEqual({ kind: "sign_in_again" });
  });
  it("reports another 403 as an error", async () => {
    expect(await startTotp(fake(403, problem(403, "forbidden")).api)).toEqual({ kind: "error" });
  });
  it("confirms with a trimmed code and returns the recovery codes once", async () => {
    const { api, calls } = fake(200, { codes: ["c1", "c2"] });
    expect(await confirmTotp(api, " 123 456 ")).toEqual({ kind: "enabled", codes: ["c1", "c2"] });
    expect(calls[0]).toMatchObject({ url: "/api/v1/me/two-step/totp/confirm", method: "POST", body: { otp: "123456" } });
  });
  it("reports a wrong code", async () => {
    expect(await confirmTotp(fake(422, validation("/otp")).api, "000000")).toEqual({ kind: "wrong_code" });
  });
});

describe("recovery codes and removal", () => {
  it("regenerates recovery codes", async () => {
    const { api, calls } = fake(200, { codes: ["n1"] });
    expect(await regenerateRecoveryCodes(api)).toEqual({ kind: "codes", codes: ["n1"] });
    expect(calls[0]).toMatchObject({ url: "/api/v1/me/two-step/recovery-codes", method: "POST" });
  });
  it("asks for a two-step sign-in when this session was not verified with it", async () => {
    expect(await regenerateRecoveryCodes(fake(409, problem(409, "two_step_not_enabled")).api)).toEqual({
      kind: "needs_two_step",
    });
  });
  it("removes the authenticator with the password or a code", async () => {
    const pw = fake(204);
    expect(await removeTotp(pw.api, { method: "password", currentPassword: "pw" })).toEqual({ kind: "done" });
    expect(pw.calls[0]).toMatchObject({
      url: "/api/v1/me/two-step/totp",
      method: "DELETE",
      body: { method: "password", currentPassword: "pw" },
    });
    const otp = fake(204);
    expect(await removeTotp(otp.api, { method: "totp", otp: " 123456 " })).toEqual({ kind: "done" });
    expect(otp.calls[0]?.body).toEqual({ method: "totp", otp: "123456" });
  });
  it("reads 403 and 409 refusals by their problem code, not the status alone (CX-S2W78-R1 M2)", async () => {
    const pw = { method: "password" as const, currentPassword: "pw" };
    expect(await removeTotp(fake(403, problem(403, "forbidden")).api, pw)).toEqual({ kind: "error" });
    expect(await regenerateRecoveryCodes(fake(409, problem(409, "conflict")).api)).toEqual({ kind: "error" });
    expect(await startTotp(fake(409, problem(409, "conflict")).api)).toEqual({ kind: "error" });
  });
  it("asks for a recent two-step sign-in on 403", async () => {
    expect(
      await removeTotp(fake(403, problem(403, "recent_two_step_required")).api, { method: "password", currentPassword: "pw" }),
    ).toEqual({ kind: "needs_two_step" });
  });
  it("reports a wrong password or code", async () => {
    expect(await removeTotp(fake(422, validation("/currentPassword")).api, { method: "password", currentPassword: "x" })).toEqual({
      kind: "wrong_credential",
    });
    expect(await removeTotp(fake(422, validation("/otp")).api, { method: "totp", otp: "000000" })).toEqual({
      kind: "wrong_credential",
    });
  });
});
