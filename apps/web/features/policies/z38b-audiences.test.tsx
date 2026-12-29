// Z-38b (owner decision D-29 (3), (4); KL-151): a version for chosen branches, departments or roles,
// and a version published ahead of its effective date. HR chooses the audience when publishing and
// reads it on each version; the reader keeps the version in force and is asked for the coming one.
// Against the fake API. Fictional data.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { HrPolicies } from "./hr-policies";
import { PoliciesReader } from "./policies-reader";
import { audienceError, audienceLine } from "./policies-client";

const today = "2026-12-17";
const file = (id: string) => ({ id, purpose: "policy_document", originalName: `${id}.pdf`, contentType: "application/pdf", sizeBytes: 1000, status: "ready", rejectionReason: null, createdAt: "2026-12-17T09:00:00Z" });
const EVERYONE = { kind: "everyone", targets: [] };
const PUNE = { kind: "branches", targets: [{ id: "b-pune", name: "Pune" }, { id: "b-che", name: "Chennai head office" }] };
const version = (n: number, over: Record<string, unknown> = {}) => ({
  id: `v${n}`, versionNumber: n, effectiveFrom: "2026-12-01", dueOn: null, audience: EVERYONE, changeSummary: null,
  publishedAt: "2026-12-01T09:05:00Z", publishedBy: "Priya HR", file: file(`f${n}`), ...over,
});
const doc = (over: Record<string, unknown> = {}) => ({
  id: "d1", title: "Office rules", category: "policy", description: null, acknowledgementRequired: true, archived: false,
  current: version(1, { audience: PUNE, acknowledgements: 0 }), versions: 1, audience: 2, acknowledged: 0, overdue: 0,
  createdAt: "2026-12-01T09:00:00Z", updatedAt: "2026-12-01T09:05:00Z", version: '"2"', ...over,
});
const OPTIONS = {
  branches: [{ id: "b-che", name: "Chennai head office" }, { id: "b-pune", name: "Pune" }],
  departments: [{ id: "d-eng", name: "Engineering" }],
  roles: [{ id: "r-hr", name: "HR" }],
};

describe("audience rules", () => {
  it("words an audience and checks a choice", () => {
    expect(audienceLine(EVERYONE as never)).toBe("Everyone");
    expect(audienceLine(PUNE as never)).toBe("Branches: Pune, Chennai head office");
    expect(audienceError("everyone", [])).toBeUndefined();
    expect(audienceError("roles", [])).toBe("Choose at least one role.");
    expect(audienceError("branches", ["b-pune"])).toBeUndefined();
  });
});

describe("HR", () => {
  it("shows each version's audience and publishes to chosen branches", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/hr/policies" && c.method === "GET") return [200, { data: [doc()] }];
      if (c.url === "/hr/policies/d1") return [200, { document: doc(), history: [version(1, { audience: PUNE, acknowledgements: 0 })], people: [], lastRemindedAt: null }, { etag: '"2"' }];
      if (c.url === "/hr/policy-audiences") return [200, OPTIONS];
      if (c.url === "/policy-document-settings") return [200, { acknowledgementDefault: true, acknowledgementDays: 14, reminderFirstDays: 7, reminderLastDays: 1, source: "D-29", version: '"1"' }, { etag: '"1"' }];
      if (c.url === "/policy-settings") return [200, { data: [] }];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<HrPolicies api={api} timeZone="Asia/Kolkata" today={today} />);
    await user.click(await screen.findByRole("button", { name: /Office rules/ }));
    const detail = await screen.findByRole("region", { name: "Office rules" });
    // D-66: each version's audience is on the Versions tab.
    await user.click(within(detail).getByRole("tab", { name: /Versions/ }));
    expect(within(detail).getAllByText(/for branches: Pune, Chennai head office/).length).toBeGreaterThan(0);
    await user.click(within(detail).getByRole("button", { name: "Publish new version" }));
    const dialog = await screen.findByRole("dialog");
    await user.selectOptions(within(dialog).getByLabelText("Who is asked"), "departments");
    const group = await within(dialog).findByRole("group", { name: "Departments" });
    await user.upload(within(dialog).getByLabelText(/Choose the PDF/), new File(["%PDF-1.4"], "rules.pdf", { type: "application/pdf" }));
    await user.click(within(dialog).getByRole("button", { name: "Publish" }));
    expect(within(dialog).getByText("Choose at least one department.")).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    await user.click(within(group).getByLabelText("Engineering"));
    expect((within(group).getByLabelText("Engineering") as HTMLInputElement).checked).toBe(true);
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("the reader", () => {
  it("keeps the version in force and asks for the coming one", async () => {
    const coming = version(2, { effectiveFrom: "2027-01-01", dueOn: "2026-12-31" });
    const { api, calls } = routedApi((c) => {
      if (c.url === "/policies") return [200, { pending: 1, data: [{ id: "d1", title: "Office rules", category: "policy", description: null, acknowledgementRequired: true, current: version(1), upcoming: coming, acknowledgedAt: null, lastAcknowledgedVersion: 1 }] }];
      if (c.url === "/team/policies") return [200, { data: [] }];
      if (c.url === "/policies/d1/acknowledge") return [200, { id: "d1", title: "Office rules", category: "policy", description: null, acknowledgementRequired: true, current: version(1), upcoming: coming, acknowledgedAt: "2026-12-17T10:00:00Z", lastAcknowledgedVersion: 2 }];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<PoliciesReader api={api} timeZone="Asia/Kolkata" today={today} />);
    expect(await screen.findByText(/Version 1 · in force since 1 Dec 2026/)).toBeTruthy();
    const next = screen.getByRole("region", { name: "Version 2 takes effect on 1 Jan 2027" });
    expect(within(next).getByRole("button", { name: /Open PDF: Office rules, version 2/ })).toBeTruthy();
    await user.click(screen.getByLabelText(/I have read and understood version 2 of Office rules/));
    await user.click(screen.getByRole("button", { name: "Acknowledge" }));
    expect(await screen.findByText(/You acknowledged version 2 on/)).toBeTruthy();
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ versionId: "v2" });
    expect(await axeViolations(container)).toEqual([]);
  });
});
