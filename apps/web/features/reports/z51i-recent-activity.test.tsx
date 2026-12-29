// Z-51i (KL-98; IMP-367; HRDashboard.dc.html "Recent employee activity · Joiners, exits and record
// changes · Audit log"): the latest employee record events from the audit log, for viewers who hold
// audit.view (org admins by default); never requested without it. Fictional data.
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { PeopleOverview } from "./overview";

const ev = (id: string, action: string, at: string, actor: string | null) => ({
  id, occurredAt: at, action, entityType: "employee", entityId: "00000000-0000-7000-8000-0000000000a5", requestId: null, details: {},
  actor: actor ? { type: "user", user: { id: "u-" + id, displayName: actor } } : { type: "system", user: null },
});

function api(subject = false) {
  return routedApi((c) => {
    if (c.url === "/branches") return [200, { data: [] }];
    if (c.url === "/reports/headcount") return [200, { on: "2026-12-12", total: 0, rows: [] }];
    if (c.url === "/reports/movement")
      return [200, { from: "2026-12-01", to: "2026-12-12", opening: 0, closing: 0, joiners: 0, leavers: 0, voluntaryLeavers: 0, involuntaryLeavers: 0, attritionPercent: null, months: [],
        rolling12: { from: "2025-12-13", to: "2026-12-12", opening: 0, closing: 0, leavers: 0, voluntaryLeavers: 0, involuntaryLeavers: 0, attritionPercent: null } }];
    if (c.url === "/audit-events")
      return [200, { data: [
        ev("1", "employee.created", "2026-12-12T05:30:00Z", "Priya HR"),
        subject
          ? { ...ev("2", "employee.position_changed", "2026-12-11T09:00:00Z", "Priya HR"), subject: { id: "00000000-0000-7000-8000-0000000000a5", employeeCode: "ATS-000005", displayName: "Meera Iyer" } }
          : ev("2", "employee.position_changed", "2026-12-11T09:00:00Z", "Priya HR"),
        ev("3", "employee.bank_change_approved", "2026-12-10T09:00:00Z", null),
      ], page: { limit: 6, nextCursor: "x" } }];
    return [404, { status: 404, title: "Not found" }];
  });
}
const base = { leave: false, attendance: false, approvals: false };

describe("recent employee activity in the people overview", () => {
  it("lists the latest employee record events, in words, with a link to the audit log", async () => {
    const { api: client, calls } = api();
    const { container } = render(<PeopleOverview api={client} today="2026-12-12" timeZone="Asia/Kolkata" can={{ ...base, audit: true }} />);
    const card = await screen.findByRole("region", { name: "Recent employee activity" });
    const items = await within(card).findAllByRole("listitem");
    // UX-A-037: a timeline; each event leads with the actor's initials (decorative) and carries a
    // tag by its kind before the actor and the time.
    expect(items.map((li) => li.textContent)).toEqual([
      "PHEmployee record createdNewPriya HR · 12 Dec, 11:00",
      "PHPosition changedChangePriya HR · 11 Dec, 14:30",
      "SBank change approvedChangeSystem · 10 Dec, 14:30",
    ]);
    expect(within(items[0]!).getByText("PH").getAttribute("aria-hidden")).toBe("true");
    expect(within(card).getByRole("link", { name: "Audit log" }).getAttribute("href")).toBe("/audit");
    const q = new URLSearchParams(calls.find((c) => c.url === "/audit-events")!.search);
    expect(q.get("entityType")).toBe("employee");
    expect(q.get("limit")).toBe("6");
    expect(await axeViolations(container)).toEqual([]);
  });

  // D-77 (UX-A-037): the design's bold name of the employee the event is about, with their avatar,
  // when the API names them (the reader may view their record); the actor stays in the meta line.
  it("leads with the employee an event is about when the API names them", async () => {
    const { container } = render(<PeopleOverview api={api(true).api} today="2026-12-12" timeZone="Asia/Kolkata" can={{ ...base, audit: true }} />);
    const card = await screen.findByRole("region", { name: "Recent employee activity" });
    const items = await within(card).findAllByRole("listitem");
    expect(items[1]!.textContent).toBe("MIMeera Iyer Position changedChangePriya HR · 11 Dec, 14:30");
    expect(within(items[1]!).getByRole("link", { name: "Meera Iyer" }).getAttribute("href")).toBe("/hr/employees/00000000-0000-7000-8000-0000000000a5");
    expect(items[0]!.textContent).toBe("PHEmployee record createdNewPriya HR · 12 Dec, 11:00");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("is left out, and not requested, without audit.view", async () => {
    const { api: client, calls } = api();
    render(<PeopleOverview api={client} today="2026-12-12" timeZone="Asia/Kolkata" can={base} />);
    await screen.findByRole("table", { name: "Branch statistics" });
    expect(screen.queryByRole("region", { name: "Recent employee activity" })).toBeNull();
    expect(calls.some((c) => c.url === "/audit-events")).toBe(false);
  });
});
