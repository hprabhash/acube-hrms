// The platform zone's browser calls (IMP-130): each answer of the platform API becomes one outcome
// for the screens. A stub fetch plays the API; synthetic data only.
import { createApiClient } from "@acube/api-client";
import { describe, expect, it, vi } from "vitest";
import {
  changeStatus,
  confirmEnrolment,
  createCompany,
  getOverview,
  listAllCompanies,
  listAudit,
  reissueInvitation,
  signIn,
  startEnrolment,
  verifyTwoStep,
} from "./platform-client";

type Reply = { status: number; body?: unknown; headers?: Record<string, string> };

function api(...replies: Reply[]) {
  const seen: Request[] = [];
  const fetch = vi.fn(async (req: Request) => {
    seen.push(req);
    const r = replies.shift() ?? { status: 500 };
    const json = r.status >= 400 ? "application/problem+json" : "application/json";
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), {
      status: r.status,
      headers: { "content-type": json, ...r.headers },
    });
  }) as unknown as typeof globalThis.fetch;
  return { client: createApiClient({ baseUrl: "http://web.test/api/v1", fetch, getCsrfToken: () => "csrf-1" }), seen };
}

const problem = (status: number, code: string, errors?: unknown[]) => ({ type: "/problems/x", title: code, status, code, requestId: "r", errors });
const session = {
  admin: { id: "a", email: "ravi@platform.example", displayName: "Ravi Menon" },
  twoStepEnrolled: true,
  twoStepVerified: false,
  idleExpiresAt: "2026-12-16T10:30:00Z",
  absoluteExpiresAt: "2026-12-16T22:00:00Z",
  csrfToken: "c",
};

describe("signIn", () => {
  it("returns the new session", async () => {
    const { client, seen } = api({ status: 200, body: session });
    expect(await signIn(client, { email: " ravi@platform.example ", password: "pw" })).toEqual({ kind: "ok", session });
    expect(seen[0]!.url).toBe("http://web.test/api/v1/platform/auth/sign-in");
    expect(await seen[0]!.clone().json()).toEqual({ email: "ravi@platform.example", password: "pw" });
  });
  it("gives one generic refusal and the wait of a limit", async () => {
    expect(await signIn(api({ status: 401, body: problem(401, "invalid_credentials") }).client, { email: "x@y.z", password: "p" })).toEqual({ kind: "invalid" });
    expect(await signIn(api({ status: 429, body: problem(429, "rate_limited"), headers: { "retry-after": "61" } }).client, { email: "x@y.z", password: "p" })).toEqual({
      kind: "limited",
      minutes: 2,
    });
  });
});

describe("verifyTwoStep", () => {
  it("sends the code by method", async () => {
    const { client, seen } = api({ status: 200, body: { ...session, twoStepVerified: true } }, { status: 200, body: session });
    expect((await verifyTwoStep(client, { method: "totp", code: " 123456 " })).kind).toBe("ok");
    expect(await seen[0]!.clone().json()).toEqual({ method: "totp", otp: "123456" });
    await verifyTwoStep(client, { method: "recovery_code", code: "abcd-efgh" });
    expect(await seen[1]!.clone().json()).toEqual({ method: "recovery_code", recoveryCode: "abcd-efgh" });
    expect(seen[1]!.headers.get("x-csrf-token")).toBe("csrf-1");
  });
  it("tells a wrong code from a lock and an ended session", async () => {
    expect(await verifyTwoStep(api({ status: 422, body: problem(422, "validation_failed") }).client, { method: "totp", code: "000000" })).toEqual({ kind: "wrong" });
    expect(
      await verifyTwoStep(api({ status: 429, body: problem(429, "two_step_locked"), headers: { "retry-after": "900" } }).client, { method: "totp", code: "000000" }),
    ).toEqual({ kind: "locked", minutes: 15 });
    expect(await verifyTwoStep(api({ status: 401, body: problem(401, "unauthenticated") }).client, { method: "totp", code: "000000" })).toEqual({ kind: "signed_out" });
  });
});

describe("startEnrolment", () => {
  it("sends the enrolment code and returns the key", async () => {
    const { client, seen } = api({ status: 200, body: { secret: "ABC", otpauthUri: "otpauth://totp/x" } });
    expect(await startEnrolment(client, " e10c ")).toEqual({ kind: "ok", secret: "ABC", uri: "otpauth://totp/x" });
    expect(await seen[0]!.clone().json()).toEqual({ enrolmentCode: "e10c" });
  });
  it("maps a wrong code, a lock and an authenticator already set up", async () => {
    expect(await startEnrolment(api({ status: 422, body: problem(422, "enrolment_code_invalid") }).client, "x")).toEqual({ kind: "invalid_code" });
    expect(await startEnrolment(api({ status: 429, body: problem(429, "two_step_locked"), headers: { "retry-after": "300" } }).client, "x")).toEqual({
      kind: "locked",
      minutes: 5,
    });
    expect(await startEnrolment(api({ status: 409, body: problem(409, "two_step_already_enabled") }).client, "x")).toEqual({ kind: "already" });
  });
});

describe("confirmEnrolment", () => {
  it("returns the recovery codes once", async () => {
    expect(await confirmEnrolment(api({ status: 200, body: { codes: ["a", "b"] } }).client, "123456")).toEqual({ kind: "ok", codes: ["a", "b"] });
    expect(await confirmEnrolment(api({ status: 422, body: problem(422, "validation_failed") }).client, "000000")).toEqual({ kind: "wrong" });
  });
});

describe("listAllCompanies", () => {
  it("reads every page", async () => {
    const t = (id: string) => ({ id, name: id, legalName: null, slug: id, employeeIdPrefix: "AB", status: "active", timezone: "UTC", suspendedAt: null, createdAt: "2026-12-01T00:00:00Z" });
    const { client, seen } = api(
      { status: 200, body: { data: [t("1")], page: { limit: 100, nextCursor: "c1" } } },
      { status: 200, body: { data: [t("2")], page: { limit: 100, nextCursor: null } } },
    );
    const out = await listAllCompanies(client);
    expect(out.kind === "ok" && out.data.map((x) => x.id)).toEqual(["1", "2"]);
    expect(new URL(seen[1]!.url).searchParams.get("cursor")).toBe("c1");
    expect(new URL(seen[0]!.url).searchParams.get("limit")).toBe("100");
  });
  it("says when the session has ended", async () => {
    expect(await listAllCompanies(api({ status: 401, body: problem(401, "unauthenticated") }).client)).toEqual({ kind: "signed_out" });
  });
});

describe("createCompany", () => {
  const form = { name: "Kestrel Labs", legalName: "", slug: "kestrel-labs", employeeIdPrefix: "KST", timezone: "Asia/Kolkata", adminName: "Kavya Rao", adminEmail: "kavya@kestrel.example", demo: false };
  it("posts the contract's shape, legal name only when given", async () => {
    const { client, seen } = api({ status: 201, body: { id: "1" } });
    expect((await createCompany(client, form)).kind).toBe("ok");
    expect(await seen[0]!.clone().json()).toEqual({
      name: "Kestrel Labs",
      slug: "kestrel-labs",
      employeeIdPrefix: "KST",
      timezone: "Asia/Kolkata",
      firstAdmin: { email: "kavya@kestrel.example", displayName: "Kavya Rao" },
      demo: false,
    });
    // D-86: the demo mark as asked.
    const marked = api({ status: 201, body: { id: "2" } });
    await createCompany(marked.client, { ...form, demo: true });
    expect((await marked.seen[0]!.clone().json()).demo).toBe(true);
  });
  it("puts a taken slug or prefix on its field", async () => {
    const taken = (pointer: string) => ({ status: 409, body: problem(409, "tenant_identifier_taken", [{ pointer, code: "taken", message: "m" }]) });
    expect(await createCompany(api(taken("/slug")).client, form)).toEqual({ kind: "taken", field: "slug" });
    expect(await createCompany(api(taken("/employeeIdPrefix")).client, form)).toEqual({ kind: "taken", field: "employeeIdPrefix" });
    expect(await createCompany(api({ status: 409, body: problem(409, "tenant_not_created") }).client, form)).toEqual({ kind: "refused" });
  });
});

describe("changeStatus and reissueInvitation", () => {
  it("sends the reason and maps the outcomes", async () => {
    const { client, seen } = api({ status: 200, body: { id: "1", status: "suspended" } });
    expect((await changeStatus(client, "1", "suspend", " Owner asked ")).kind).toBe("ok");
    expect(seen[0]!.url).toBe("http://web.test/api/v1/platform/tenants/1/suspend");
    expect(await seen[0]!.clone().json()).toEqual({ reason: "Owner asked" });
    expect(await changeStatus(api({ status: 409, body: problem(409, "no_change") }).client, "1", "reactivate", "r")).toEqual({ kind: "no_change" });
    expect(await changeStatus(api({ status: 404, body: problem(404, "not_found") }).client, "1", "reactivate", "r")).toEqual({ kind: "not_found" });
    expect(await reissueInvitation(api({ status: 204 }).client, "1")).toEqual({ kind: "ok" });
    expect(await reissueInvitation(api({ status: 409, body: problem(409, "reissue_not_available") }).client, "1")).toEqual({ kind: "not_available" });
  });
});

describe("getOverview and listAudit", () => {
  it("loads, pages and reports an ended session", async () => {
    expect(await getOverview(api({ status: 401, body: problem(401, "unauthenticated") }).client)).toEqual({ kind: "signed_out" });
    expect((await getOverview(api({ status: 500 }).client)).kind).toBe("error");
    const { client, seen } = api({ status: 200, body: { data: [], page: { limit: 50, nextCursor: "n" } } });
    expect(await listAudit(client, "c")).toEqual({ kind: "ok", data: { events: [], next: "n" } });
    expect(new URL(seen[0]!.url).searchParams.get("cursor")).toBe("c");
  });
});
