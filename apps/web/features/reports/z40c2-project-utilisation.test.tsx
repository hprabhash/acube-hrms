// Z-40c2 (owner decision D-24 (6); KL-96): a project manager's utilisation and hours on the projects
// they manage, with a period. Fictional data only.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { ProjectUtilisation } from "./project-utilisation";
import type { UtilisationReport } from "./reports-client";

const REPORT: UtilisationReport = {
  from: "2026-12-01",
  to: "2026-12-23",
  weeklyHours: 40,
  leaveDayHours: 8,
  approvedHours: 96,
  billableHours: 80,
  availableHours: 123.43,
  utilisationPercent: 64.81,
  people: [
    {
      employee: { id: "e1", employeeCode: "ATS-000007", displayName: "Kavya Menon" },
      branch: { id: "b1", name: "Chennai head office" },
      department: null,
      approvedHours: 96,
      billableHours: 80,
      availableHours: 123.43,
      leaveDays: 1,
      utilisationPercent: 64.81,
    },
  ],
  projects: [
    { client: { id: "c1", code: "NWM", name: "Northwind Mills" }, project: { id: "p1", code: "NWM-ERP", name: "ERP rollout" }, approvedHours: 80, billableHours: 80, people: 1 },
  ],
};

describe("project utilisation", () => {
  it("shows utilisation of the people on my projects for the month so far, from the project route", async () => {
    const { api, calls } = routedApi((c) => (c.url === "/projects/reports/utilisation" ? [200, REPORT] : [404]));
    const { container } = render(<ProjectUtilisation api={api} today="2026-12-23" />);
    expect(await screen.findByRole("table", { name: "Utilisation by person" })).toBeTruthy();
    expect(screen.getByText("Kavya Menon")).toBeTruthy();
    expect(screen.getByRole("table", { name: "Hours by project" })).toBeTruthy();
    expect(calls.find((c) => c.url === "/projects/reports/utilisation")?.search).toBe("?from=2026-12-01&to=2026-12-23");
    expect(screen.queryByLabelText("Branch")).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("checks the period before asking", async () => {
    const { api, calls } = routedApi(() => [200, REPORT]);
    render(<ProjectUtilisation api={api} today="2026-12-23" />);
    await screen.findByRole("table", { name: "Utilisation by person" });
    await userEvent.clear(screen.getByLabelText("From"));
    await userEvent.type(screen.getByLabelText("From"), "2027-01-10");
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(calls.filter((c) => c.search.includes("2027-01-10"))).toHaveLength(0);
  });
});
