// Team leave (IMP-073): a manager sees who of their direct reports is away today and who is
// coming up, from GET /leave/requests?team=true over the next 60 days.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { TeamLeave } from "./team-leave";

const person = (id: string, displayName: string) => ({ id, employeeCode: `ATS-${id}`, displayName });
const cl = { id: "t1", code: "CL", name: "Casual leave", paid: true };
const req = (id: string, who: ReturnType<typeof person>, startDate: string, endDate: string, status: string, days = "1") => ({
  id,
  employee: who,
  leaveType: cl,
  startDate,
  endDate,
  startHalf: "full",
  endHalf: "full",
  days,
  reason: null,
  status,
  approvalRequestId: null,
  decisionComment: null,
  createdAt: "2026-12-01T00:00:00Z",
  version: "1",
});
const page = (data: unknown[], nextCursor: string | null = null) => ({ data, page: { limit: 25, nextCursor } });
const wfh = (id: string, who: ReturnType<typeof person>, startDate: string, endDate: string, status: string, days = 1) => ({
  employee: who,
  request: { id, startDate, endDate, days, reason: "Fictional: a delivery", status, approvalRequestId: null, decisionComment: null, createdAt: "2026-12-01T00:00:00Z" },
});

describe("TeamLeave", () => {
  it("shows who is away each day this week, leave and work from home apart (KL-99)", async () => {
    const { api, calls } = routedApi((c) =>
      c.url === "/leave/requests"
        ? [
            200,
            page([
              req("r1", person("1", "Divya Natarajan"), "2026-12-14", "2026-12-15", "approved", "2"),
              req("r2", person("2", "Ravi Kumar"), "2026-12-16", "2026-12-16", "pending"),
            ]),
          ]
        : c.url === "/leave/work-from-home"
          ? [200, page([wfh("w1", person("3", "Meena Krishnan"), "2026-12-17", "2026-12-18", "approved", 2)])]
          : [500],
    );
    const { container } = render(<TeamLeave api={api} today="2026-12-16" />);
    const week = await screen.findByRole("region", { name: "Who's away this week" });
    expect(week.textContent).toMatch(/Your team · Mon 14 – Fri 18 Dec/);
    const days = within(within(week).getByRole("list", { name: "Days this week" })).getAllByRole("listitem");
    expect(days.map((d) => d.textContent)).toEqual([
      "Mon14Divya Natarajan on leave",
      "Tue15Divya Natarajan on leave",
      "Wed16Nobody away",
      "Thu17Meena Krishnan working from home",
      "Fri18Meena Krishnan working from home",
    ]);
    expect(days[2]!.getAttribute("aria-current")).toBe("date");
    const q = new URLSearchParams(calls.find((c) => c.url === "/leave/requests")!.search);
    expect(q.get("from")).toBe("2026-12-14");
    // Leave that ended before today shows in the strip, not in the lists.
    expect(within(screen.getByRole("region", { name: /^Away today/ })).queryByText("Divya Natarajan")).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows next week's days at the weekend", async () => {
    const { api } = routedApi((c) => (c.url === "/leave/requests" || c.url === "/leave/work-from-home" ? [200, page([])] : [500]));
    render(<TeamLeave api={api} today="2026-12-12" />);
    expect((await screen.findByRole("region", { name: "Who's away next week" })).textContent).toMatch(/Mon 14 – Fri 18 Dec/);
  });

  it("shows who is away today and who is coming up", async () => {
    const { api, calls } = routedApi((c) =>
      c.url === "/leave/requests"
        ? [
            200,
            page([
              req("r1", person("1", "Divya Natarajan"), "2026-12-11", "2026-12-12", "approved", "2"),
              req("r2", person("2", "Ravi Kumar"), "2026-12-18", "2026-12-18", "pending"),
            ]),
          ]
        : c.url === "/leave/work-from-home"
          ? [200, page([wfh("w1", person("3", "Meena Krishnan"), "2026-12-15", "2026-12-16", "approved", 2), wfh("w2", person("2", "Ravi Kumar"), "2026-12-01", "2026-12-01", "approved")])]
          : [500],
    );
    const { container } = render(<TeamLeave api={api} today="2026-12-12" />);
    const today = await screen.findByRole("region", { name: /^Away today/ });
    expect(await within(today).findByText("Divya Natarajan")).toBeTruthy();
    const next = screen.getByRole("region", { name: /^Coming up/ });
    expect(within(next).getByText("Ravi Kumar")).toBeTruthy();
    expect(within(next).getByText("Pending")).toBeTruthy();
    const q = new URLSearchParams(calls.find((c) => c.url === "/leave/requests")!.search);
    expect([q.get("team"), q.get("from"), q.get("to")]).toEqual(["true", "2026-12-12", "2027-02-09"]);
    // KL-124 (IMP-214): work from home in the same window, from its own list; past days are left out.
    const home = screen.getByRole("region", { name: /^Working from home/ });
    expect(within(home).getByText("Meena Krishnan")).toBeTruthy();
    expect(within(home).getByText("Work from home · Tue 15 – Wed 16 Dec · 2 days")).toBeTruthy();
    expect(within(home).queryByText("Ravi Kumar")).toBeNull();
    const w = new URLSearchParams(calls.find((c) => c.url === "/leave/work-from-home")!.search);
    expect([w.get("team"), w.get("from"), w.get("to")]).toEqual(["true", "2026-12-12", "2027-02-09"]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("reads every page", async () => {
    const { api } = routedApi((c) => {
      if (c.url === "/leave/work-from-home") return [200, page([])];
      if (c.url !== "/leave/requests") return [500];
      return new URLSearchParams(c.search).get("cursor")
        ? [200, page([req("r2", person("2", "Ravi Kumar"), "2026-12-20", "2026-12-20", "approved")])]
        : [200, page([req("r1", person("1", "Divya Natarajan"), "2026-12-19", "2026-12-19", "approved")], "c2")];
    });
    render(<TeamLeave api={api} today="2026-12-12" />);
    const next = await screen.findByRole("region", { name: /^Coming up/ });
    expect(await within(next).findByText("Ravi Kumar")).toBeTruthy();
  });

  it("says so when nobody in the team has leave", async () => {
    const { api } = routedApi(() => [200, page([])]);
    render(<TeamLeave api={api} today="2026-12-12" />);
    expect(await screen.findByText("No leave in your team")).toBeTruthy();
  });

  it("shows a failure with a retry", async () => {
    let fail = true;
    const { api } = routedApi(() => (fail ? [500, { status: 500, title: "Server error" }] : [200, page([])]));
    render(<TeamLeave api={api} today="2026-12-12" />);
    await screen.findByRole("alert");
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(await screen.findByText("No leave in your team")).toBeTruthy();
  });

  it("says when the list stopped before the end (CL-TL-1 #1)", async () => {
    let n = 0;
    const { api } = routedApi((c) =>
      c.url === "/leave/work-from-home" ? [200, page([])] : [200, page([req(`r${++n}`, person(String(n), `Person ${n}`), "2026-12-20", "2026-12-20", "approved")], `c${n}`)],
    );
    render(<TeamLeave api={api} today="2026-12-12" />);
    expect(await screen.findByText(/list is incomplete/)).toBeTruthy();
  });

  it("explains that waiting requests may already be under way (CL-TL-1 #2)", async () => {
    const { api } = routedApi((c) =>
      c.url === "/leave/work-from-home" ? [200, page([])] : [200, page([req("r1", person("1", "Divya Natarajan"), "2026-12-20", "2026-12-20", "pending")])],
    );
    render(<TeamLeave api={api} today="2026-12-12" />);
    expect(await screen.findByText(/including requests already under way/)).toBeTruthy();
  });
});
