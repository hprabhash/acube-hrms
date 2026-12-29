// Z-38a (owner decision D-29 (1), (2), (6); KL-151): due dates for policy acknowledgements. The
// reader sees when an acknowledgement is due, or that it is overdue; a manager sees which reports
// are waiting; HR chooses a due date when publishing, sees how many are overdue, and keeps the days
// in the policies settings. Against the fake API. Fictional data.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { HrPolicies } from "./hr-policies";
import { PoliciesReader } from "./policies-reader";
import { acknowledgedLine, dueError, dueLine, settingsDaysErrors } from "./policies-client";

const today = "2026-12-17";
const file = { id: "f2", purpose: "policy_document", originalName: "Code.pdf", contentType: "application/pdf", sizeBytes: 1000, status: "ready", rejectionReason: null, createdAt: "2026-12-17T09:00:00Z" };
const version = (over: Record<string, unknown> = {}) => ({
  // Z-38b added each version's audience (required in the contract): everyone here.
  id: "v2", versionNumber: 2, effectiveFrom: "2026-12-17", dueOn: "2026-12-31", audience: { kind: "everyone", targets: [] }, changeSummary: null,
  publishedAt: "2026-12-17T09:05:00Z", publishedBy: "Priya HR", file, ...over,
});
const item = (over: Record<string, unknown> = {}) => ({
  id: "d1", title: "Code of conduct", category: "policy", description: null, acknowledgementRequired: true,
  current: version(), acknowledgedAt: null, lastAcknowledgedVersion: null, ...over,
});
const doc = (over: Record<string, unknown> = {}) => ({
  id: "d1", title: "Code of conduct", category: "policy", description: null, acknowledgementRequired: true, archived: false,
  current: version({ acknowledgements: 1 }), versions: 2, audience: 4, acknowledged: 1, overdue: 3,
  createdAt: "2026-12-01T09:00:00Z", updatedAt: "2026-12-17T09:05:00Z", version: '"3"', ...over,
});
const SETTINGS = { acknowledgementDefault: true, acknowledgementDays: 14, reminderFirstDays: 7, reminderLastDays: 1, source: "Owner decision D-29", version: '"100"' };
const team = [
  { employee: { id: "e2", employeeCode: "ATS-000002", displayName: "Ravi K" }, document: { id: "d1", title: "Code of conduct" }, versionNumber: 2, dueOn: "2026-12-10" },
];

describe("policy due date rules", () => {
  it("checks a due date and words it", () => {
    expect(dueError("", today)).toBeUndefined();
    expect(dueError("2026-12-16", today)).toBe("Choose a due date from today to a year ahead.");
    expect(dueError("2027-12-18", today)).toBe("Choose a due date from today to a year ahead.");
    expect(dueError("2026-12-31", today)).toBeUndefined();
    expect(dueLine("2026-12-31", today)).toBe("Acknowledge by 31 Dec 2026");
    expect(dueLine("2026-12-17", today)).toBe("Acknowledge by today, 17 Dec 2026");
    expect(dueLine("2026-12-10", today)).toBe("Overdue: it was due on 10 Dec 2026");
    expect(settingsDaysErrors({ acknowledgementDays: "0", reminderFirstDays: "7", reminderLastDays: "1" })).toEqual({ acknowledgementDays: "Give 1 to 180 days." });
    expect(settingsDaysErrors({ acknowledgementDays: "14", reminderFirstDays: "1", reminderLastDays: "7" })).toEqual({
      reminderLastDays: "The last reminder comes fewer days before the due date than the first.",
    });
    expect(settingsDaysErrors({ acknowledgementDays: "14", reminderFirstDays: "0", reminderLastDays: "3" })).toEqual({});
    expect(acknowledgedLine(doc() as never)).toBe("1 of 4 acknowledged (25%) · 3 overdue");
  });
});

describe("the reader", () => {
  it("shows when each acknowledgement is due, and a manager's reports still waiting", async () => {
    const { api } = routedApi((c) => {
      if (c.url === "/policies") return [200, { pending: 2, data: [item(), item({ id: "d3", title: "IT security", current: version({ id: "v3", dueOn: "2026-12-10" }) })] }];
      if (c.url === "/team/policies") return [200, { data: team }];
      return [500];
    });
    const { container } = render(<PoliciesReader api={api} timeZone="Asia/Kolkata" today={today} />);
    expect(await screen.findByText("Acknowledge by 31 Dec 2026")).toBeTruthy();
    expect(screen.getByText("Overdue: it was due on 10 Dec 2026")).toBeTruthy();
    const mine = await screen.findByRole("region", { name: "Your team" });
    expect(within(mine).getByText("Ravi K")).toBeTruthy();
    expect(within(mine).getByText(/Code of conduct, version 2/)).toBeTruthy();
    expect(within(mine).getByText("Overdue: it was due on 10 Dec 2026")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows no team section to someone with no reports waiting", async () => {
    const { api } = routedApi((c) => (c.url === "/policies" ? [200, { pending: 1, data: [item()] }] : c.url === "/team/policies" ? [200, { data: [] }] : [500]));
    render(<PoliciesReader api={api} timeZone="Asia/Kolkata" today={today} />);
    await screen.findByText("Acknowledge by 31 Dec 2026");
    expect(screen.queryByRole("region", { name: "Your team" })).toBeNull();
  });
});

describe("HR", () => {
  function hrApi(over: (c: { url: string; method: string }) => [number, unknown?, Record<string, string>?] | undefined = () => undefined) {
    return routedApi((c) => {
      const o = over(c);
      if (o) return o;
      if (c.url === "/hr/policies" && c.method === "GET") return [200, { data: [doc()] }];
      if (c.url === "/hr/policies/d1") return [200, { document: doc(), history: [version({ acknowledgements: 1 })], people: [], lastRemindedAt: null }, { etag: '"3"' }];
      if (c.url === "/policy-document-settings") return [200, SETTINGS, { etag: '"100"' }];
      if (c.url === "/policy-settings") return [200, { data: [] }];
      return [500];
    });
  }

  it("shows the overdue count and the due date, and publishes with a chosen due date", async () => {
    const { api, calls } = hrApi((c) => (c.url === "/hr/policies/d1/versions" ? [201, doc({ current: version({ versionNumber: 3 }) })] : c.url.startsWith("/files") ? [500] : undefined));
    const user = userEvent.setup();
    render(<HrPolicies api={api} timeZone="Asia/Kolkata" today={today} />);
    await user.click(await screen.findByRole("button", { name: /Code of conduct/ }));
    const detail = await screen.findByRole("region", { name: "Code of conduct" });
    expect(within(detail).getAllByText(/due 31 Dec 2026/).length).toBeGreaterThan(0);
    expect(within(detail).getByText(/3 overdue/)).toBeTruthy();
    await user.click(within(detail).getByRole("button", { name: "Publish new version" }));
    const dialog = await screen.findByRole("dialog");
    const due = within(dialog).getByLabelText(/Acknowledge by/);
    expect(within(dialog).getByText("Leave it empty for 14 days after publishing.")).toBeTruthy();
    expect(within(dialog).getByText(/and by email where your company sends email/)).toBeTruthy();
    await user.type(due, "2026-12-01");
    await user.click(within(dialog).getByRole("button", { name: "Publish" }));
    expect(within(dialog).getByText("Choose a due date from today to a year ahead.")).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("keeps the due and reminder days in the settings", async () => {
    const { api, calls } = hrApi((c) => (c.url === "/policy-document-settings" && c.method === "PUT" ? [200, { ...SETTINGS, acknowledgementDays: 10 }] : undefined));
    const user = userEvent.setup();
    render(<HrPolicies api={api} timeZone="Asia/Kolkata" today={today} />);
    const card = await screen.findByRole("region", { name: /Policies settings/ });
    const days = await within(card).findByLabelText(/Days to acknowledge/);
    await user.clear(days);
    await user.type(days, "10");
    await user.clear(within(card).getByLabelText(/Last reminder/));
    await user.type(within(card).getByLabelText(/Last reminder/), "9");
    await user.click(within(card).getByRole("button", { name: "Save the days" }));
    expect(within(card).getByText("The last reminder comes fewer days before the due date than the first.")).toBeTruthy();
    await user.clear(within(card).getByLabelText(/Last reminder/));
    await user.type(within(card).getByLabelText(/Last reminder/), "2");
    await user.click(within(card).getByRole("button", { name: "Save the days" }));
    // The outcome is a toast (D-68): its title names it, the sentence says what happened.
    expect((await screen.findByRole("status", { name: "Settings saved" })).textContent).toContain("The days are saved.");
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ acknowledgementDefault: true, acknowledgementDays: 10, reminderFirstDays: 7, reminderLastDays: 2 });
  });
});
