// Z-51e (IMP-350; KL-98; HRDashboard.dc.html "Working from home"): the people overview's
// Attendance today card counts the people working from home today: approved work-from-home
// requests covering today, one per person, read only with leave access. Fictional data only.
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { PeopleOverview } from "./overview";

const person = (id: string, name: string) => ({ id, employeeCode: `ATS-${id}`, displayName: name });
const wfh = (id: string, who: ReturnType<typeof person>, start: string, end: string) => ({
  employee: who,
  request: { id, startDate: start, endDate: end, days: 1, reason: "Plumber visit", status: "approved", approvalRequestId: null, decisionComment: null, createdAt: "2026-12-01T00:00:00Z", secondStep: false },
});
const meena = person("0101", "Meena S");

function api() {
  return routedApi((c) => {
    if (c.url === "/reports/headcount") return [200, { on: "2026-12-12", total: 10, rows: [] }];
    if (c.url === "/reports/attendance") return [200, { from: "2026-12-12", to: "2026-12-12", rows: [] }];
    if (c.url === "/leave/work-from-home")
      return [
        200,
        {
          data: [wfh("w1", meena, "2026-12-11", "2026-12-12"), wfh("w2", meena, "2026-12-12", "2026-12-12"), wfh("w3", person("0102", "Ravi K"), "2026-12-12", "2026-12-14")],
          page: { nextCursor: null },
        },
      ];
    return [404, { status: 404, title: "Not found" }];
  });
}

describe("working from home today on the people overview (Z-51e)", () => {
  it("counts each person working from home today once", async () => {
    const { api: client, calls } = api();
    render(<PeopleOverview api={client} today="2026-12-12" can={{ leave: true, attendance: true, approvals: false }} />);
    const card = screen.getByRole("region", { name: "Attendance today" });
    const label = await within(card).findByText("Working from home");
    expect(label.nextSibling?.textContent).toBe("2");
    const q = new URLSearchParams(calls.find((c) => c.url === "/leave/work-from-home")!.search);
    expect([q.get("status"), q.get("from"), q.get("to")]).toEqual(["approved", "2026-12-12", "2026-12-12"]);
    expect(within(card).queryByText(/there are no shifts yet/)).toBeNull();
  });

  it("is not read without leave access", async () => {
    const { api: client, calls } = api();
    render(<PeopleOverview api={client} today="2026-12-12" can={{ leave: false, attendance: true, approvals: false }} />);
    const card = screen.getByRole("region", { name: "Attendance today" });
    expect(await within(card).findByText(/people checked in/)).toBeTruthy();
    expect(within(card).queryByText("Working from home")).toBeNull();
    expect(calls.some((c) => c.url === "/leave/work-from-home")).toBe(false);
  });
});
