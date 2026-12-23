// One mapping from API answers to screen outcomes for every module (docs/api/README.md):
// success with its ETag, and each refusal the contract defines.
import { afterEach, describe, expect, it } from "vitest";
import { call, failMessage } from "./api-result";
import { connectionState, resetConnection } from "./connection";

const answer = (status: number, body?: unknown, headers: Record<string, string> = {}) => async () => {
  const response = new Response(body === undefined ? null : JSON.stringify(body), { status, headers });
  return status < 400 ? { response, data: body } : { response, error: body };
};

describe("call", () => {
  it("returns the data and ETag on success", async () => {
    expect(await call(answer(200, { a: 1 }, { etag: '"7"' }))).toEqual({ kind: "ok", data: { a: 1 }, etag: '"7"' });
    expect(await call(answer(201, { a: 2 }))).toEqual({ kind: "ok", data: { a: 2 }, etag: undefined });
    expect(await call(answer(204))).toEqual({ kind: "ok", data: undefined, etag: undefined });
  });

  it.each([
    [401, { kind: "signed_out" }],
    [403, { kind: "forbidden" }],
    [404, { kind: "not_found" }],
    [412, { kind: "stale" }],
    [428, { kind: "stale" }],
    [500, { kind: "error" }],
  ])("maps %i", async (status, want) => {
    expect(await call(answer(status, { status }))).toEqual(want);
  });

  it("keeps a refusal's reason code, never the generic one", async () => {
    expect(await call(answer(403, { status: 403, code: "not_dominant" }))).toEqual({ kind: "forbidden", code: "not_dominant" });
    expect(await call(answer(403, { status: 403, code: "forbidden" }))).toEqual({ kind: "forbidden" });
  });

  it("keeps a conflict's code", async () => {
    expect(await call(answer(409, { status: 409, code: "duplicate_name" }))).toEqual({ kind: "conflict", code: "duplicate_name" });
  });

  it("reads 422 field errors by pointer", async () => {
    const r = await call(answer(422, { status: 422, errors: [{ pointer: "/name", code: "too_long" }, { pointer: "/parentDepartmentId", code: "cycle" }, { code: "invalid" }] }));
    expect(r).toEqual({ kind: "invalid", fields: { name: "too_long", parentDepartmentId: "cycle", "": "invalid" } });
  });

  it("reads a limit in minutes", async () => {
    expect(await call(answer(429, { status: 429 }, { "retry-after": "61" }))).toEqual({ kind: "limited", minutes: 2 });
  });

  it("treats a network failure as an error", async () => {
    expect(await call(async () => { throw new TypeError("offline"); })).toEqual({ kind: "error" });
  });
});

// IMP-127: the 503 and offline states learn from every API call.
afterEach(() => resetConnection());

describe("call and the connection store", () => {
  it("maps 503 to unavailable and marks the service unavailable", async () => {
    expect(await call(answer(503, { status: 503, code: "unavailable" }))).toEqual({ kind: "unavailable" });
    expect(connectionState().unavailable).toBe(true);
  });

  it("marks the browser offline on a network failure, and back online on the next answer", async () => {
    await call(async () => { throw new TypeError("Failed to fetch"); });
    expect(connectionState().offline).toBe(true);
    await call(answer(404, { status: 404 }));
    expect(connectionState().offline).toBe(false);
  });

  it("says plainly that ACUBE is unavailable, without naming a cause", () => {
    expect(failMessage({ kind: "unavailable" })).toBe("ACUBE is unavailable right now. Try again in a few minutes.");
    // A write to an area an org admin has locked (IMP-152) says so on every owning screen.
    expect(failMessage({ kind: "conflict", code: "setting_locked" })).toBe("An org admin has locked this setting. Ask an org admin to unlock it on Policy settings.");
    // Z-50b (D-33): a company past its trial and grace, and one at its seat limit, say so on every screen.
    expect(failMessage({ kind: "conflict", code: "company_read_only" })).toBe("Your company's trial has ended, so changes are paused. Viewing and downloads still work. Ask your administrator.");
    expect(failMessage({ kind: "conflict", code: "seat_limit" })).toBe("Your company has used all its seats, so no one new can be added. Ask your administrator.");
  });
});
