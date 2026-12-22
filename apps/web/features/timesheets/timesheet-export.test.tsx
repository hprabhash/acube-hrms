// The timesheet hours export (Z-34c; owner decisions D-23 (5), D-08): HR, or a project's manager for
// their project, asks the API for a month's hours as a private CSV file and opens it. Fictional data.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { TimesheetExport } from "./timesheet-export";
import { ProjectHours } from "@/features/projects/project-hours";

function server() {
  const opened: string[] = [];
  const r = routedApi((c) => {
    if (c.url === "/timesheets/exports") return [200, { exportId: "x1", fileId: "f1", fileName: "timesheet-hours.csv", rows: 212, expiresAt: "2026-12-22T09:00:00Z" }];
    if (c.url === "/files/f1/download-link") return [200, { url: "https://files.example/f1", expiresAt: "2026-12-22T09:05:00Z" }];
    if (c.url === "/projects/p1/timesheet-entries") return [200, { data: [], totalHours: 0 }];
    return [404, {}];
  });
  return { ...r, opened };
}

describe("TimesheetExport", () => {
  it("exports last month's hours by default and opens the file", async () => {
    const { api, calls, opened } = server();
    const user = userEvent.setup();
    const { container } = render(<TimesheetExport api={api} today="2026-12-22" openUrl={(u) => opened.push(u)} />);
    const month = screen.getByLabelText("Month") as HTMLSelectElement;
    expect(month.value).toBe("2026-11");
    expect(month.options).toHaveLength(13);
    expect(await axeViolations(container)).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Export CSV" }));
    await screen.findByText(/212/);
    expect(calls.find((c) => c.url === "/timesheets/exports")?.body).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(opened).toEqual(["https://files.example/f1"]);
  });

  it("exports a project's month from its hours section, only with the export permission", async () => {
    const { api, calls, opened } = server();
    const user = userEvent.setup();
    const { rerender } = render(<ProjectHours api={api} projectId="p1" today="2026-12-11" canExport={false} />);
    await screen.findByText(/No hours booked/);
    expect(screen.queryByRole("button", { name: "Export CSV" })).toBeNull();
    rerender(<ProjectHours api={api} projectId="p1" today="2026-12-11" canExport openUrl={(u) => opened.push(u)} />);
    await user.click(await screen.findByRole("button", { name: "Export CSV" }));
    await screen.findByText(/212/);
    expect(calls.find((c) => c.url === "/timesheets/exports")?.body).toEqual({ from: "2026-12-01", to: "2026-12-31", projectId: "p1" });
  });
});
