// Browser calls for Organisation (ORG-003 to ORG-006, HR-015, PORT-003): each sends the
// contract's request and maps the answer through the shared result mapping.
import { describe, expect, it } from "vitest";
import { fakeApi } from "@/lib/fake-api";
import {
  addHoliday,
  createBranch,
  createCalendar,
  createDepartment,
  createDesignation,
  getSettings,
  listBranches,
  listCalendars,
  listDepartments,
  listDesignations,
  listMyHolidays,
  publishCalendar,
  updateBranch,
  updateDepartment,
  updateDesignation,
  updateSettings,
} from "./org-client";

const branch = { id: "b1", code: "CHN", name: "Chennai", city: "Chennai", state: "Tamil Nadu", status: "active", version: '"5"' };

describe("organization client", () => {
  it("lists records", async () => {
    for (const [fn, path] of [
      [listBranches, "/api/v1/branches"],
      [listDepartments, "/api/v1/departments"],
      [listDesignations, "/api/v1/designations"],
    ] as const) {
      const { api, calls } = fakeApi(200, { data: [branch] });
      expect(await fn(api)).toEqual({ kind: "ok", data: [branch], etag: undefined });
      expect(calls[0]).toMatchObject({ method: "GET", url: path });
    }
  });

  it("creates with the body given and maps a duplicate", async () => {
    const { api, calls } = fakeApi(201, branch, { etag: '"5"' });
    expect(await createBranch(api, { code: "CHN", name: "Chennai" })).toMatchObject({ kind: "ok", data: branch });
    expect(calls[0]).toMatchObject({ method: "POST", url: "/api/v1/branches", body: { code: "CHN", name: "Chennai" } });
    expect(calls[0]!.headers.get("x-csrf-token")).toBe("csrf-1");
    expect(await createDepartment(fakeApi(409, { status: 409, code: "duplicate_name" }).api, { name: "HR" })).toEqual({ kind: "conflict", code: "duplicate_name" });
    expect(await createDesignation(fakeApi(422, { status: 422, errors: [{ pointer: "/name", code: "too_long" }] }).api, { name: "x" })).toEqual({ kind: "invalid", fields: { name: "too_long" } });
  });

  it("updates with the row's version as If-Match", async () => {
    for (const [fn, path] of [
      [updateBranch, "/api/v1/branches/r1"],
      [updateDepartment, "/api/v1/departments/r1"],
      [updateDesignation, "/api/v1/designations/r1"],
    ] as const) {
      const { api, calls } = fakeApi(200, branch);
      await fn(api, "r1", '"5"', { name: "New" });
      expect(calls[0]).toMatchObject({ method: "PATCH", url: path, body: { name: "New" } });
      expect(calls[0]!.headers.get("if-match")).toBe('"5"');
    }
    expect(await updateBranch(fakeApi(412, { status: 412 }).api, "r1", '"4"', { name: "x" })).toEqual({ kind: "stale" });
  });

  it("reads and changes settings with the ETag", async () => {
    const settings = { passwordMinLength: 12 };
    const { api } = fakeApi(200, settings, { etag: '"9"' });
    expect(await getSettings(api)).toEqual({ kind: "ok", data: settings, etag: '"9"' });
    const w = fakeApi(200, settings, { etag: '"10"' });
    await updateSettings(w.api, '"9"', { passwordMinLength: 14 });
    expect(w.calls[0]).toMatchObject({ method: "PATCH", url: "/api/v1/organization/settings", body: { passwordMinLength: 14 } });
    expect(w.calls[0]!.headers.get("if-match")).toBe('"9"');
  });

  it("works with holiday calendars", async () => {
    let f = fakeApi(200, { data: [] });
    await listCalendars(f.api, 2027);
    expect(f.calls[0]).toMatchObject({ method: "GET", url: "/api/v1/holiday-calendars", search: "?year=2027" });
    f = fakeApi(201, {});
    await createCalendar(f.api, { year: 2027 });
    expect(f.calls[0]).toMatchObject({ method: "POST", url: "/api/v1/holiday-calendars", body: { year: 2027 } });
    f = fakeApi(201, {});
    await addHoliday(f.api, "c1", { date: "2027-01-26", name: "Republic Day" });
    expect(f.calls[0]).toMatchObject({ method: "POST", url: "/api/v1/holiday-calendars/c1/holidays", body: { date: "2027-01-26", name: "Republic Day" } });
    f = fakeApi(200, {});
    await publishCalendar(f.api, "c1");
    expect(f.calls[0]).toMatchObject({ method: "POST", url: "/api/v1/holiday-calendars/c1/publish" });
    expect(await publishCalendar(fakeApi(409, { status: 409, code: "calendar_published" }).api, "c1")).toEqual({ kind: "conflict", code: "calendar_published" });
  });

  it("lists my holidays for a year", async () => {
    const f = fakeApi(200, { data: [{ id: "h1", date: "2026-01-26", name: "Republic Day" }] });
    expect(await listMyHolidays(f.api, 2026)).toMatchObject({ kind: "ok", data: [{ name: "Republic Day" }] });
    expect(f.calls[0]).toMatchObject({ url: "/api/v1/me/holidays", search: "?year=2026" });
  });
});
