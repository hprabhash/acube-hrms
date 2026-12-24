// LVE-006 (IMP-384; Leave.dc.html "Who's away this week · Your team"): any employee sees who on their
// team is away this week, as a Monday-to-Friday strip and a list with a Leave or WFH pill and the
// dates; never a leave type. Fictional data only.
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { TeamAwayCard, awayWhen } from "./team-away";

const entries = [
  { employeeId: "e2", name: "Farhan Ahmed", relation: "peer", kind: "leave", status: "approved", startDate: "2026-12-01", endDate: "2026-12-01" },
  { employeeId: "e3", name: "Meena Krishnan", relation: "manager", kind: "leave", status: "approved", startDate: "2026-12-02", endDate: "2026-12-03" },
  { employeeId: "e1", name: "Divya Natarajan", relation: "self", kind: "wfh", status: "pending", startDate: "2026-12-04", endDate: "2026-12-04" },
];

describe("Who's away this week (LVE-006)", () => {
  it("words the dates as the design does", () => {
    expect(awayWhen(entries[0]!, "2026-12-01")).toBe("Today, Tue 1 Dec");
    expect(awayWhen(entries[1]!, "2026-12-01")).toBe("Wed 2 – Thu 3 Dec");
    expect(awayWhen(entries[2]!, "2026-12-01")).toBe("Fri 4 Dec · waiting for approval");
    expect(awayWhen({ ...entries[1]!, startDate: "2026-11-27", endDate: "2026-12-08" }, "2026-12-01")).toBe("Fri 27 Nov – Tue 8 Dec");
  });

  it("asks for this week and lists the team, with no leave type", async () => {
    const { api, calls } = routedApi((c) => (c.url === "/me/team-away" ? [200, { from: "2026-11-30", to: "2026-12-06", entries }] : [404]));
    const { container } = render(<TeamAwayCard api={api} today="2026-12-01" />);
    const card = await screen.findByRole("region", { name: "Who's away this week" });
    expect(await within(card).findByText("Farhan Ahmed")).toBeTruthy();
    expect(calls[0]!.search).toBe("?from=2026-11-30&to=2026-12-06");
    expect(within(card).getByText("Your team · 30 Nov – 6 Dec")).toBeTruthy();
    expect(within(card).getAllByText("Leave")).toHaveLength(2);
    expect(within(card).getByText("WFH")).toBeTruthy();
    // The strip: Tuesday has one person away, Wednesday and Thursday one; Friday's request is pending, so no dot.
    expect(within(card).getByRole("listitem", { name: "Tue 1 Dec: 1 away" })).toBeTruthy();
    expect(within(card).getByRole("listitem", { name: "Fri 4 Dec: nobody away" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says when nobody is away", async () => {
    const { api } = routedApi((c) => (c.url === "/me/team-away" ? [200, { from: "2026-11-30", to: "2026-12-06", entries: [] }] : [404]));
    render(<TeamAwayCard api={api} today="2026-12-02" />);
    expect(await screen.findByText("Nobody on your team is away this week.")).toBeTruthy();
  });
});
