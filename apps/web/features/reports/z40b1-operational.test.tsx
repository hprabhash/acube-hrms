// Z-40b1 (owner decision D-24 (5); KL-96): timesheet utilisation, assets held and returned, and help
// desk volumes and times, each a tab of the reports page with its own table. Fictional data only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { AssetResult, HelpdeskResult, Reports, UtilisationResult } from "./reports";
import type { AssetReport, HelpdeskReport, UtilisationReport } from "./reports-client";

const asha = { id: "e1", employeeCode: "ATS-000001", displayName: "Asha Rao" };
const hq = { id: "b1", name: "Chennai head office" };
const UTIL: UtilisationReport = {
  from: "2026-02-01", to: "2026-02-28", weeklyHours: 40, leaveDayHours: 8,
  approvedHours: 10, billableHours: 8, availableHours: 152, utilisationPercent: 5.26,
  people: [{ employee: asha, branch: hq, department: null, approvedHours: 10, billableHours: 8, availableHours: 152, leaveDays: 1, utilisationPercent: 5.26 }],
  projects: [{ client: { id: "c1", code: "CL40", name: "Client 40" }, project: { id: "p1", code: "P40", name: "Billable 40" }, approvedHours: 8, billableHours: 8, people: 1 }],
};
const ASSETS: AssetReport = {
  from: "2026-02-01", to: "2026-02-28", held: 2, issued: 1, returned: 1, overdue: 1,
  categories: [
    { category: "laptop", held: 1, issued: 1, returned: 0, returnedDamagedOrLost: 0, overdue: 1 },
    { category: "phone", held: 0, issued: 0, returned: 1, returnedDamagedOrLost: 1, overdue: 0 },
  ],
  holders: [{ employee: asha, branch: hq, department: null, held: 2, overdue: 1, tags: ["LAP-Z40", "MON-Z40"] }],
};
const DESK: HelpdeskReport = {
  from: "2026-02-01", to: "2026-02-28", raised: 2, resolved: 2, openAtEnd: 1, medianFirstResponseHours: 3, medianResolutionHours: 20,
  categories: [{ category: "it", raised: 2, resolved: 2, openAtEnd: 1, medianFirstResponseHours: 3, medianResolutionHours: 20 }],
};
const tile = (k: string) => screen.getByText(k, { selector: "dt" }).nextElementSibling?.textContent;

describe("timesheet utilisation", () => {
  it("shows billable over available hours by person and by project, and says how available hours are counted", async () => {
    const { container } = render(<UtilisationResult r={UTIL} />);
    expect(tile("Billable hours")).toBe("8 h");
    expect(tile("Available hours")).toBe("152 h");
    expect(tile("Utilisation")).toBe("5.26%");
    expect(screen.getByText(/40 hours a week over the days each person was employed/)).toBeTruthy();
    const people = screen.getByRole("table", { name: "Utilisation by person" });
    expect(within(people).getByText("Asha Rao")).toBeTruthy();
    expect(within(people).getByRole("columnheader", { name: "Leave days" })).toBeTruthy();
    const projects = screen.getByRole("table", { name: "Hours by project" });
    expect(within(projects).getByText("Billable 40")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows a dash when no hours are available", () => {
    render(<UtilisationResult r={{ ...UTIL, availableHours: 0, utilisationPercent: null, people: [], projects: [] }} />);
    expect(tile("Utilisation")).toBe("—");
    expect(screen.getByText("No one in this period")).toBeTruthy();
  });
});

describe("assets", () => {
  it("shows what is held on the last day, handed over, returned and overdue, by category and holder", async () => {
    const { container } = render(<AssetResult r={ASSETS} />);
    expect(tile("Held on 28 Feb 2026")).toBe("2");
    expect(tile("Overdue")).toBe("1");
    const cats = screen.getByRole("table", { name: "Assets by category" });
    expect(within(cats).getByText("Laptop")).toBeTruthy();
    expect(within(cats).getByRole("columnheader", { name: "Damaged or lost" })).toBeTruthy();
    const holders = screen.getByRole("table", { name: "Who holds assets" });
    expect(within(holders).getByText("LAP-Z40, MON-Z40")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("help desk", () => {
  it("shows volumes and median times by queue", async () => {
    const { container } = render(<HelpdeskResult r={DESK} />);
    expect(tile("Raised")).toBe("2");
    expect(tile("Median first response")).toBe("3 h");
    expect(tile("Median resolution")).toBe("20 h");
    expect(within(screen.getByRole("table", { name: "Help desk by queue" })).getByText("IT")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says so when the viewer handles no queue", () => {
    render(<HelpdeskResult r={{ ...DESK, raised: 0, resolved: 0, openAtEnd: 0, medianFirstResponseHours: null, medianResolutionHours: null, categories: [] }} />);
    expect(screen.getByText("No help desk queues")).toBeTruthy();
  });
});

describe("the reports page", () => {
  it("opens each new report from its tab and exports it", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/branches" || c.url === "/departments") return [200, { data: [] }];
      if (c.url === "/reports/utilisation") return [200, UTIL];
      if (c.url === "/reports/assets") return [200, ASSETS];
      if (c.url === "/reports/helpdesk") return [200, DESK];
      if (c.url === "/reports/exports") return [200, { exportId: "x1", fileId: "f1", fileName: "utilisation.csv", rows: 2, expiresAt: "2026-03-01T10:00:00Z" }];
      return [404];
    });
    render(<Reports api={api} today="2026-02-28" available={["utilisation", "assets", "helpdesk"]} canExport />);
    expect(await screen.findByRole("table", { name: "Utilisation by person" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Assets" }));
    expect(await screen.findByRole("table", { name: "Assets by category" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Help desk" }));
    expect(await screen.findByRole("table", { name: "Help desk by queue" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    expect(calls.some((a) => a.url === "/reports/exports" && (a.body as { report?: string })?.report === "helpdesk")).toBe(true);
  });
});
