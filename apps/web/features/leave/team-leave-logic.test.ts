// Team leave (07-xx "team leave calendar"; IMP-073): a manager's direct reports who are away
// today and who will be away in the coming weeks, from their leave requests.
import { describe, expect, it } from "vitest";
import { awayOn, groupTeamLeave, teamWeek, teamWindow } from "./team-leave-logic";

const req = (
  id: string,
  startDate: string,
  endDate: string,
  status: "pending" | "approved" | "rejected" | "cancelled" = "approved",
  displayName = "Same Person",
) => ({ id, startDate, endDate, status, employee: { displayName } });

describe("teamWindow", () => {
  it("runs from today for 60 days at the weekend", () => {
    expect(teamWindow("2026-12-12")).toEqual({ from: "2026-12-12", to: "2027-02-09" });
  });
});

describe("groupTeamLeave", () => {
  it("splits who is away today from who is coming up, leaving out refused and withdrawn requests", () => {
    const g = groupTeamLeave(
      [
        req("later", "2026-12-20", "2026-12-21"),
        req("today", "2026-12-10", "2026-12-12"),
        req("soon", "2026-12-14", "2026-12-14", "pending"),
        req("refused", "2026-12-12", "2026-12-12", "rejected"),
        req("withdrawn", "2026-12-15", "2026-12-15", "cancelled"),
        req("over", "2026-12-01", "2026-12-11"),
      ],
      "2026-12-12",
    );
    expect(g.today.map((r) => r.id)).toEqual(["today"]);
    expect(g.upcoming.map((r) => r.id)).toEqual(["soon", "later"]);
  });

  it("counts a pending request today as away only once it is approved", () => {
    const g = groupTeamLeave([req("asked", "2026-12-12", "2026-12-12", "pending")], "2026-12-12");
    expect(g.today).toEqual([]);
    expect(g.upcoming.map((r) => r.id)).toEqual(["asked"]);
  });

  it("lists a pending request already under way with the coming ones, first (CL-TL-1 #2)", () => {
    const g = groupTeamLeave([req("later", "2026-12-14", "2026-12-14"), req("underway", "2026-12-11", "2026-12-13", "pending")], "2026-12-12");
    expect(g.today).toEqual([]);
    expect(g.upcoming.map((r) => r.id)).toEqual(["underway", "later"]);
  });

  it("orders the same dates by name (CL-TL-1 #5)", () => {
    const g = groupTeamLeave(
      [req("z", "2026-12-14", "2026-12-14", "approved", "Zara"), req("a", "2026-12-14", "2026-12-14", "approved", "Anand")],
      "2026-12-12",
    );
    expect(g.upcoming.map((r) => r.id)).toEqual(["a", "z"]);
  });
});

// KL-99: the design's "Who's away this week" strip, Monday to Friday.
describe("teamWeek", () => {
  it("is this week's Monday to Friday on a weekday, and next week's at the weekend", () => {
    expect(teamWeek("2026-12-16")).toEqual({ next: false, days: ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"] });
    expect(teamWeek("2026-12-14").days[0]).toBe("2026-12-14");
    expect(teamWeek("2026-12-18").days[4]).toBe("2026-12-18");
    expect(teamWeek("2026-12-12")).toEqual({ next: true, days: ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"] });
    expect(teamWeek("2026-12-13").next).toBe(true);
    expect(teamWeek("2026-12-31").days).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01"]);
  });

  it("loads from the week's Monday when that is before today", () => {
    expect(teamWindow("2026-12-16")).toEqual({ from: "2026-12-14", to: "2027-02-13" });
    expect(teamWindow("2026-12-12")).toEqual({ from: "2026-12-12", to: "2027-02-09" });
  });
});

describe("awayOn", () => {
  const r = (id: string, startDate: string, endDate: string, status: "approved" | "pending" | "rejected" | "cancelled", name = id) => ({ id, startDate, endDate, status, employee: { displayName: name } });
  it("lists the people with approved time covering the day, once each, by name", () => {
    const rows = [r("a", "2026-12-14", "2026-12-16", "approved", "Ravi"), r("b", "2026-12-15", "2026-12-15", "pending", "Asha"), r("c", "2026-12-15", "2026-12-15", "approved", "Divya"), r("d", "2026-12-15", "2026-12-15", "approved", "Ravi")];
    expect(awayOn(rows, "2026-12-15")).toEqual(["Divya", "Ravi"]);
    expect(awayOn(rows, "2026-12-17")).toEqual([]);
  });
});
