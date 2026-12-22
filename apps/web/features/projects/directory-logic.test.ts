// IMP-134: the client directory's rules, written before the code (RED first).
import { describe, expect, it } from "vitest";
import {
  addDays,
  allocationSub,
  assignmentState,
  assignmentSub,
  budget,
  codeFromName,
  hoursLabel,
  mondayOf,
  timeline,
  trend,
  validateAssign,
  validateClient,
  validateProject,
  directoryCan,
} from "./directory-logic";

const TODAY = "2026-12-07";

describe("codeFromName", () => {
  it("makes the code the API would make", () => {
    expect(codeFromName("Kaveri Retail")).toBe("KAVERI-RETAIL");
    expect(codeFromName("  Kaveri  retail! ")).toBe("KAVERI-RETAIL");
    expect(codeFromName("தமிழ் நிறுவனம்")).toBe("CLIENT");
    expect(codeFromName("Northwind Retail and Wholesale Distribution")).toBe("NORTHWIND-RETAIL-AND");
    expect(codeFromName("Northwind Retail and Wholesale Distribution").length).toBeLessThanOrEqual(20);
  });
});

describe("dates", () => {
  it("finds the Monday and adds days", () => {
    expect(mondayOf("2026-12-07")).toBe("2026-12-07");
    expect(mondayOf("2026-12-13")).toBe("2026-12-07");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("timeline", () => {
  it("follows the design's sub-lines", () => {
    expect(timeline("2026-04-01", "2027-03-31", "active", TODAY)).toMatchObject({ sub: "4 months left", tone: "default" });
    expect(timeline("2026-06-15", "2027-01-15", "active", TODAY).sub).toBe("About a month left");
    expect(timeline("2027-02-01", "2028-01-31", "on_hold", TODAY).sub).toBe("Starts in 2 months");
    expect(timeline("2026-12-20", null, "active", TODAY).sub).toBe("Starts 20 Dec 2026");
    expect(timeline("2026-03-01", "2026-11-27", "closed", TODAY)).toMatchObject({ sub: "Ended 27 Nov 2026", pct: 100 });
    expect(timeline("2026-10-01", "2026-12-31", "on_hold", TODAY)).toMatchObject({ sub: "24 days left", tone: "warning" });
    expect(timeline("2026-10-01", "2026-12-08", "active", TODAY).sub).toBe("1 day left");
    // Ending soon is within 30 days, as for assignments (Codex IMP-134, Low).
    expect(timeline("2026-10-01", "2027-01-06", "active", TODAY)).toMatchObject({ sub: "30 days left", tone: "warning" });
    expect(timeline("2026-10-01", "2027-01-07", "active", TODAY)).toMatchObject({ sub: "About a month left", tone: "default" });
    expect(timeline("2026-01-01", null, "active", TODAY)).toMatchObject({ sub: "Ongoing", pct: null });
  });
  it("marks a closed project as ended even before its end date", () => {
    expect(timeline("2026-01-01", "2027-06-30", "closed", TODAY).sub).toBe("Closed");
  });
});

describe("budget", () => {
  it("warns from the project's warn-at and flags over budget", () => {
    expect(budget("3120.00", "4800.00", 80)).toMatchObject({ pct: 65, tone: "ok", label: "3,120 / 4,800 h" });
    expect(budget("1410.00", "1600.00", 80)).toMatchObject({ pct: 88, tone: "warning" });
    expect(budget("1410.00", "1600.00", 90)).toMatchObject({ pct: 88, tone: "ok" });
    expect(budget("2050.00", "2000.00", 80)).toMatchObject({ pct: 103, tone: "over" });
    expect(budget("640.00", null, 80)).toMatchObject({ pct: null, tone: null, label: "640 h logged", note: "No budget set" });
    expect(budget("0.00", "0.00", 80)).toMatchObject({ pct: null, note: "No budget set" });
  });
  it("formats hours with Indian grouping", () => {
    expect(hoursLabel("123456.50")).toBe("1,23,456.5 h");
  });
});

describe("assignments", () => {
  const a = (startDate: string, endDate: string | null) => ({ startDate, endDate });
  it("tells current, ending soon, upcoming and ended apart", () => {
    expect(assignmentState(a("2026-04-01", null), TODAY)).toBe("current");
    expect(assignmentState(a("2026-04-01", "2026-12-31"), TODAY)).toBe("ending");
    expect(assignmentState(a("2026-04-01", "2027-01-06"), TODAY)).toBe("ending");
    expect(assignmentState(a("2026-04-01", "2027-01-07"), TODAY)).toBe("current");
    expect(assignmentState(a("2026-12-08", null), TODAY)).toBe("upcoming");
    expect(assignmentState(a("2026-03-01", "2026-12-06"), TODAY)).toBe("ended");
  });
  it("says what is left", () => {
    expect(assignmentSub(a("2026-03-01", "2026-11-27"), TODAY)).toBe("Ended · time can't be logged");
    expect(assignmentSub(a("2026-04-01", "2026-12-31"), TODAY)).toBe("24 days left");
    expect(assignmentSub(a("2026-04-01", "2027-01-20"), TODAY)).toBe("About a month left");
    expect(assignmentSub(a("2026-04-01", "2027-03-31"), TODAY)).toBe("4 months left");
    expect(assignmentSub(a("2026-04-01", null), TODAY)).toBe("Ongoing");
    expect(assignmentSub(a("2027-01-04", null), TODAY)).toBe("Starts 4 Jan 2027");
  });
  it("names full and part time", () => {
    expect(allocationSub("100.00")).toBe("Full time");
    expect(allocationSub("60.00")).toBe("Part time");
  });
});

describe("trend", () => {
  it("compares the last month with the one before", () => {
    expect(trend([{ month: "2026-10-01", hours: 812 }, { month: "2026-11-01", hours: 780 }])).toBe("▼ 4% vs Oct");
    expect(trend([{ month: "2026-10-01", hours: 100 }, { month: "2026-11-01", hours: 150 }])).toBe("▲ 50% vs Oct");
    expect(trend([{ month: "2026-10-01", hours: 100 }, { month: "2026-11-01", hours: 100 }])).toBe("Flat vs Oct");
    expect(trend([{ month: "2026-10-01", hours: 0 }, { month: "2026-11-01", hours: 10 }])).toBeNull();
  });
});

describe("validation", () => {
  it("checks the project form as the design does", () => {
    expect(validateProject({ name: "", clientId: "", code: "", startDate: "", endDate: "", externalKey: "", warnAt: "", estimatedHours: "" }, false)).toEqual({
      name: "Project name is required.",
      clientId: "Client is required.",
      code: "Project code is required.",
      startDate: "Start date is required.",
    });
    const ok = { name: "POS", clientId: "c", code: "POS", startDate: "2026-04-01", endDate: "", externalKey: "", warnAt: "", estimatedHours: "" };
    expect(validateProject(ok, false)).toEqual({});
    expect(validateProject({ ...ok, endDate: "2026-03-01" }, false)).toEqual({ endDate: "End date is before the start date." });
    expect(validateProject({ ...ok, externalKey: "krt" }, false)).toEqual({ externalKey: "Use 2–10 capital letters, digits or underscores, starting with a letter." });
    expect(validateProject({ ...ok, warnAt: "0" }, false)).toEqual({ warnAt: "Use 1–100%." });
    expect(validateProject({ ...ok, estimatedHours: "-4" }, false)).toEqual({ estimatedHours: "Enter hours as a number, up to 2 decimal places." });
    expect(validateProject({ ...ok, code: "bad code" }, false)).toEqual({ code: "Use up to 20 capital letters, digits, - or _, starting with a letter or digit." });
    expect(validateProject({ ...ok, clientId: "", code: "", startDate: "" }, true)).toEqual({});
  });
  it("checks the client form", () => {
    expect(validateClient({ name: " ", code: "", contactEmail: "", contactPhone: "" })).toEqual({ name: "Client name is required." });
    expect(validateClient({ name: "Kaveri", code: "", contactEmail: "sunita@", contactPhone: "call me" })).toEqual({
      contactEmail: "Enter a valid email.",
      contactPhone: "Enter a phone number: digits, spaces, brackets or hyphens, optionally starting with +.",
    });
    expect(validateClient({ name: "Kaveri", code: "KAV", contactEmail: "sunita.rao@kaveri.example", contactPhone: "+91 44 2811 4500" })).toEqual({});
  });
  it("checks the assign form", () => {
    expect(validateAssign({ employeeId: "", projectId: "", startDate: "", endDate: "", allocation: "" })).toEqual({
      employeeId: "Person is required.",
      projectId: "Project is required.",
      startDate: "From is required.",
      allocation: "Choose a share of their week.",
    });
    expect(validateAssign({ employeeId: "e", projectId: "p", startDate: "2026-12-10", endDate: "2026-12-01", allocation: "50" })).toEqual({
      endDate: "End date is before the start date.",
    });
    expect(validateAssign({ employeeId: "e", projectId: "p", startDate: "2026-12-10", endDate: "", allocation: "120" })).toEqual({
      allocation: "Use more than 0 and up to 100%.",
    });
  });
});

describe("directoryCan", () => {
  const g = (code: string, scope = "all") => ({ code, scope });
  // Z-36: the answer also says whether the income tab is offered (viewIncome).
  it("offers client changes only to all-branch holders, as the API (Codex IMP-134, High)", () => {
    expect(directoryCan([g("projects.master.manage"), g("projects.assignments.view"), g("projects.assignments.manage")])).toEqual({
      manageProjects: true,
      manageClients: true,
      viewAssignments: true,
      manageAssignments: true,
      viewIncome: false,
    });
    expect(directoryCan([g("projects.master.manage", "branches"), g("projects.assignments.view", "branches")])).toEqual({
      manageProjects: true,
      manageClients: false,
      viewAssignments: true,
      manageAssignments: false,
      viewIncome: false,
    });
    expect(directoryCan([g("projects.master.view")])).toEqual({ manageProjects: false, manageClients: false, viewAssignments: false, manageAssignments: false, viewIncome: false });
  });

  it("offers project income to all-branch billing viewers only, as the API (Z-36; D-26 (8))", () => {
    expect(directoryCan([g("projects.master.view"), g("projects.billing.view")]).viewIncome).toBe(true);
    expect(directoryCan([g("projects.master.view"), g("projects.billing.view", "branches")]).viewIncome).toBe(false);
  });
});