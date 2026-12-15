// The project manager dashboard's arithmetic and wording (IMP-132; PMDashboard.dc.html).
import { describe, expect, it } from "vitest";
import { barWidth, flagText, hoursText, isoWeekOf, reviewLabel, shiftWeek, subtitle, trendBars, weekRange } from "./pm-logic";

const SETTINGS = { weeklyHours: 40, leaveDayHours: 8, underUtilisationPercent: 60, overUtilisationPercent: 110, approvalWaitDays: 2 };

describe("pm-logic", () => {
  it("names weeks as the design does, across months and years", () => {
    expect(weekRange("2026-11-23", "2026-11-29")).toBe("23 – 29 Nov");
    expect(weekRange("2026-11-30", "2026-12-06")).toBe("30 Nov – 6 Dec");
    expect(weekRange("2026-12-28", "2027-01-03")).toBe("28 Dec 2026 – 3 Jan 2027");
  });

  it("moves between ISO weeks, including week 53 and the turn of the year", () => {
    expect(isoWeekOf("2026-12-16")).toBe("2026-W51");
    expect(isoWeekOf("2027-01-01")).toBe("2026-W53");
    expect(isoWeekOf("2027-01-04")).toBe("2027-W01");
    expect(shiftWeek("2026-W53", 1)).toBe("2027-W01");
    expect(shiftWeek("2027-W01", -1)).toBe("2026-W53");
    expect(shiftWeek("2026-W48", -52)).toBe("2025-W48");
  });

  it("shows hours to one decimal and scales the utilisation bar to 120%", () => {
    expect(hoursText("41.50")).toBe("41.5");
    expect(hoursText("40.00")).toBe("40");
    expect(hoursText("1128.25")).toBe("1,128.3");
    expect(barWidth(100)).toBeCloseTo(83.33, 1);
    expect(barWidth(60)).toBe(50);
    expect(barWidth(150)).toBe(100);
    expect(barWidth(null)).toBe(0);
  });

  it("words each flag from the data and the settings", () => {
    const flag = { days: null, employeeId: null, projectId: null, requestId: null, percent: null };
    expect(flagText({ ...flag, kind: "missing_timesheet", name: "Ravi Shankar" }, SETTINGS, "23 – 29 Nov")).toEqual({
      tone: "warning",
      title: "Ravi Shankar has not submitted a timesheet",
      sub: "For 23 – 29 Nov, which has ended",
    });
    expect(flagText({ ...flag, kind: "over_utilised", name: "Asha A", percent: 115 }, SETTINGS, "")).toEqual({
      tone: "warning",
      title: "Asha A logged 115% of available hours",
      sub: "Above the 110% band",
    });
    expect(flagText({ ...flag, kind: "under_utilised", name: "Divya Natarajan", percent: 25 }, SETTINGS, "")).toEqual({
      tone: "info",
      title: "Divya Natarajan logged 25% of available hours",
      sub: "Below the 60% band",
    });
    expect(flagText({ ...flag, kind: "budget", name: "POS Modernisation", percent: 83 }, SETTINGS, "", { endDate: "2027-01-15", left: "10.00" })).toEqual({
      tone: "warning",
      title: "POS Modernisation is at 83% of budgeted hours",
      sub: "Project ends 15 Jan 2027 · 10 h left",
    });
    expect(flagText({ ...flag, kind: "budget", name: "Ongoing", percent: 104 }, SETTINGS, "", { endDate: null, left: "-4.00" }).sub).toBe("No end date · 4 h over");
    expect(flagText({ ...flag, kind: "approval_waiting", name: "Asha A", days: 3 }, SETTINGS, "")).toEqual({
      tone: "warning",
      title: "Asha A's timesheet has waited 3 days",
      sub: "Longer than 2 days",
    });
    expect(flagText({ ...flag, kind: "approval_waiting", name: "Asha A", days: 1 }, { ...SETTINGS, approvalWaitDays: 0 }, "").title).toBe("Asha A's timesheet has waited 1 day");
  });

  it("scales the trend to its busiest week and labels what is still pending", () => {
    const bars = trendBars([
      { weekStart: "2026-11-16", submittedHours: "200.00", approvedHours: "200.00", pendingHours: "0.00" },
      { weekStart: "2026-11-23", submittedHours: "100.00", approvedHours: "60.00", pendingHours: "40.00" },
    ]);
    expect(bars).toEqual([
      { week: "16 Nov", submitted: 200, approved: 200, pending: 0, sPx: 130, aPx: 130, gap: "0 h" },
      { week: "23 Nov", submitted: 100, approved: 60, pending: 40, sPx: 65, aPx: 39, gap: "40 h" },
    ]);
    expect(trendBars([{ weekStart: "2026-11-23", submittedHours: "0.00", approvedHours: "0.00", pendingHours: "0.00" }])[0]).toMatchObject({ sPx: 0, aPx: 0 });
  });

  it("writes the header from the team and the projects", () => {
    const p = (client: string, name: string) => ({ client: { name: client }, name });
    expect(subtitle(8, [p("Kaveri Retail", "POS Modernisation"), p("Meridian Health", "Claims Portal")])).toBe(
      "8 people on Kaveri Retail · POS Modernisation and Meridian Health · Claims Portal",
    );
    expect(subtitle(1, [p("Kaveri Retail", "POS Modernisation")])).toBe("1 person on Kaveri Retail · POS Modernisation");
    expect(subtitle(12, [p("A", "One"), p("B", "Two"), p("C", "Three"), p("D", "Four")])).toBe("12 people on 4 projects");
    expect(subtitle(0, [p("A", "One")])).toBe("No one was assigned to your projects that week");
    expect(subtitle(0, [])).toBe("You have no open projects");
    expect(reviewLabel(6)).toBe("Review 6 timesheets");
    expect(reviewLabel(1)).toBe("Review 1 timesheet");
    expect(reviewLabel(0)).toBe("Open approvals");
  });
});
