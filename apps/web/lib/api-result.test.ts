// One mapping from API answers to screen outcomes for every module (docs/api/README.md):
// success with its ETag, and each refusal the contract defines.
import { describe, expect, it } from "vitest";
import { call } from "./api-result";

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
