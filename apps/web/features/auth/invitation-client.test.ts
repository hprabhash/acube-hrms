// Accepting an invitation (16-03-c1; HR-005, AUTH-010): inspect the emailed token, then set the
// first password. Every unusable link is one outcome: the page never says which (§8).
import { describe, expect, it, vi } from "vitest";
import { createApiClient } from "@acube/api-client";
import { acceptInvitation, inspectInvitation } from "./invitation-client";

function fake(status: number, body?: unknown, headers: Record<string, string> = {}) {
  const calls: { url: string; body: unknown }[] = [];
  const fetch = vi.fn(async (input: Request | string | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(String(input), init);
    const text = await req.text();
    calls.push({ url: new URL(req.url).pathname, body: text ? JSON.parse(text) : undefined });
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json", ...headers },
    });
  });
  const api = createApiClient({ baseUrl: "http://web.test/api/v1", fetch: fetch as unknown as typeof globalThis.fetch });
  return { api, calls };
}

const SUMMARY = {
  organizationName: "Tenant A Pvt Ltd",
  email: "chitra@tenant-a.example",
  displayName: "Chitra C",
  expiresAt: "2026-12-18T08:00:00Z",
  methods: ["password", "google"],
};

describe("inspectInvitation", () => {
  it("posts the token in the body and returns the summary", async () => {
    const { api, calls } = fake(200, SUMMARY);
    const out = await inspectInvitation(api, "tok-123456789012345678");
    expect(calls).toEqual([{ url: "/api/v1/auth/invitations/inspect", body: { token: "tok-123456789012345678" } }]);
    expect(out).toEqual({ kind: "valid", invitation: { ...SUMMARY, methods: ["password", "google"] } });
  });

  it.each([404, 422])("treats %i as an unusable link", async (status) => {
    expect(await inspectInvitation(fake(status, { status }).api, "t".repeat(20))).toEqual({ kind: "link_unusable" });
  });

  it("reports a limit in minutes", async () => {
    expect(await inspectInvitation(fake(429, { status: 429 }, { "retry-after": "120" }).api, "t".repeat(20))).toEqual({ kind: "limited", minutes: 2 });
  });

  it.each([500, 401])("treats %i as an error", async (status) => {
    expect(await inspectInvitation(fake(status, { status }).api, "t".repeat(20))).toEqual({ kind: "error" });
  });

  it("treats a network failure as an error", async () => {
    const api = createApiClient({ baseUrl: "http://web.test/api/v1", fetch: (async () => { throw new TypeError("offline"); }) as unknown as typeof fetch });
    expect(await inspectInvitation(api, "t".repeat(20))).toEqual({ kind: "error" });
  });
});

describe("acceptInvitation", () => {
  it("posts the token and new password; 200 signed in is done", async () => {
    const { api, calls } = fake(200, { outcome: "signed_in", session: {} });
    expect(await acceptInvitation(api, "t".repeat(20), "Pw-123456789a")).toEqual({ kind: "done" });
    expect(calls[0]).toEqual({ url: "/api/v1/auth/invitations/accept", body: { token: "t".repeat(20), newPassword: "Pw-123456789a" } });
  });

  it.each(["too_short", "too_long", "invalid", "not_allowed"])("maps the password rule %s", async (code) => {
    const { api } = fake(422, { status: 422, errors: [{ pointer: "/newPassword", code }] });
    expect(await acceptInvitation(api, "t".repeat(20), "x")).toEqual({ kind: "password_refused", code });
  });

  it("treats 404 as an unusable link", async () => {
    expect(await acceptInvitation(fake(404, { status: 404 }).api, "t".repeat(20), "x")).toEqual({ kind: "link_unusable" });
  });

  it("treats an unknown 422 and an unexpected 200 as errors", async () => {
    expect(await acceptInvitation(fake(422, { status: 422, errors: [{ pointer: "/newPassword", code: "weird" }] }).api, "t".repeat(20), "x")).toEqual({ kind: "error" });
    expect(await acceptInvitation(fake(200, { outcome: "two_step_required" }).api, "t".repeat(20), "x")).toEqual({ kind: "error" });
  });

  it("says when the company's IP allow-list refuses the address (D-52)", async () => {
    expect(await acceptInvitation(fake(403, { status: 403, code: "network_not_allowed" }).api, "t".repeat(20), "x")).toEqual({ kind: "network" });
  });

  it("reports a limit", async () => {
    expect(await acceptInvitation(fake(429, { status: 429 }, { "retry-after": "30" }).api, "t".repeat(20), "x")).toEqual({ kind: "limited", minutes: 1 });
  });
});
