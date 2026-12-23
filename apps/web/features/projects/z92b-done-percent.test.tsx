// Z-92b (owner decision D-45; KL-137; TIME-007): a project's entries show each entry's Done % as
// entered, never averaged. The column appears only when an entry in the range has one, so a company
// with Done % off sees no change. Fictional data.
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { ProjectHours } from "./project-hours";

const row = (over: Record<string, unknown> = {}) => ({
  id: "x1",
  employee: { id: "e1", employeeCode: "ATS-000001", displayName: "Asha A" },
  workDate: "2026-12-01",
  title: "Fix GST rounding",
  jiraRef: null,
  actualHours: 3.5,
  donePercent: null,
  note: null,
  weekId: "w1",
  weekStatus: "submitted",
  canQuery: false,
  ...over,
});

const server = (data: unknown[]) =>
  routedApi((c) =>
    c.method === "GET" && c.url.startsWith("/projects/p1/timesheet-entries") ? [200, { data, totalHours: 5 }] : [404, {}],
  ).api;

describe("Done % on a project's entries", () => {
  it("shows each entry's own Done %, a dash where none", async () => {
    render(<ProjectHours api={server([row({ donePercent: 40 }), row({ id: "x2", title: "Release notes", actualHours: 1.5 })])} projectId="p1" today="2026-12-11" />);
    const table = await screen.findByRole("table", { name: "Hours booked to this project" });
    expect(within(table).getByRole("columnheader", { name: "Done %" })).toBeTruthy();
    const [, first, second] = within(table).getAllByRole("row");
    expect(within(first!).getByText("40%")).toBeTruthy();
    expect(within(second!).getByText("—")).toBeTruthy();
    expect(screen.queryByText(/average/i)).toBeNull();
  });

  it("leaves the column out when no entry has one", async () => {
    render(<ProjectHours api={server([row()])} projectId="p1" today="2026-12-11" />);
    const table = await screen.findByRole("table", { name: "Hours booked to this project" });
    expect(within(table).queryByRole("columnheader", { name: "Done %" })).toBeNull();
  });
});
