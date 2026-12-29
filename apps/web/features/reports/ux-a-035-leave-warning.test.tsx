// UX-A-035 (HRDashboard.dc.html L1081; D-78 (2)): the Leave overview card draws the design's
// warning callout for each branch whose busiest day this month reaches the leave settings' share,
// from the leave report's crowding block; none when no branch reaches it. Fictional data only.
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { PeopleOverview } from "./overview";

const ROW = { leaveType: { id: "t1", code: "CL", name: "Casual leave", paid: true }, approvedDays: 4, approvedRequests: 2, pendingRequests: 1, people: 2 };

function api(branches: unknown[]) {
  return routedApi((c) => {
    if (c.url === "/reports/headcount") return [200, { on: "2026-12-12", total: 10, rows: [] }];
    if (c.url === "/reports/leave") return [200, { from: "2026-12-01", to: "2026-12-31", rows: [ROW], crowding: { thresholdPercent: 25, branches } }];
    if (c.url === "/leave/requests") return [200, { data: [], page: { limit: 50, nextCursor: null } }];
    return [404, { status: 404, title: "Not found" }];
  });
}

describe("the leave overview warning (UX-A-035)", () => {
  it("warns for each branch that reaches the share", async () => {
    const { api: client } = api([
      { branch: { id: "b1", name: "Coimbatore" }, date: "2026-12-24", onLeave: 3, headcount: 10 },
      { branch: { id: "b2", name: "Head office" }, date: "2026-12-09", onLeave: 5, headcount: 20 },
    ]);
    const { container } = render(<PeopleOverview api={client} today="2026-12-12" can={{ leave: true, attendance: false, approvals: false }} />);
    const card = screen.getByRole("region", { name: /Leave overview/ });
    const note = await within(card).findByRole("note", { name: "Thin cover" });
    expect(note.querySelector("svg.lucide-triangle-alert")).not.toBeNull();
    expect(within(note).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Coimbatore, Thu 24 Dec: 3 of 10 people on approved leave (30%).",
      "Head office, Wed 9 Dec: 5 of 20 people on approved leave (25%).",
    ]);
    expect(within(note).getByText("You are warned at 25% of a branch, set in leave policy.")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("draws nothing when no branch reaches it", async () => {
    const { api: client } = api([]);
    render(<PeopleOverview api={client} today="2026-12-12" can={{ leave: true, attendance: false, approvals: false }} />);
    const card = screen.getByRole("region", { name: /Leave overview/ });
    await within(card).findByText("days approved");
    expect(within(card).queryByRole("note")).toBeNull();
  });
});
