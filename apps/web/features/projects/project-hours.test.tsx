// Hours booked to a project (Z-34a; owner decision D-23 (1)): its manager, or HR, sees every entry
// booked to it in a range; the manager queries an entry with a note, which sends a submitted week
// back to the employee. Project managers approve nothing. Fictional data.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { ProjectHours } from "./project-hours";

const row = (over: Record<string, unknown> = {}) => ({
  id: "x1",
  employee: { id: "e1", employeeCode: "ATS-000001", displayName: "Asha A" },
  workDate: "2026-12-01",
  title: "Fix GST rounding on split-tender payments",
  jiraRef: "KRT-1051",
  actualHours: 3.5,
  note: null,
  weekId: "w1",
  weekStatus: "submitted",
  canQuery: true,
  ...over,
});

function server(data = [row(), row({ id: "x2", title: "Release notes", actualHours: 1, weekStatus: "approved", canQuery: false })]) {
  let sent = false;
  return routedApi((c) => {
    if (c.method === "GET" && c.url.startsWith("/projects/p1/timesheet-entries"))
      return [200, { data: sent ? data.map((d) => (d.id === "x1" ? { ...d, weekStatus: "draft" } : d)) : data, totalHours: 4.5 }];
    if (c.method === "POST" && c.url === "/timesheets/entries/x1/query") {
      sent = true;
      return [200, { id: "q1", entryId: "x1", project: { id: "p1", code: "POS", name: "POS Modernisation" }, note: (c.body as { note: string }).note, askedBy: "Pooja", at: "2026-12-05T05:00:00Z", sentBack: true }];
    }
    return [404, {}];
  });
}

describe("ProjectHours", () => {
  it("lists the month's entries with their total, and asks for the month chosen", async () => {
    const { api, calls } = server();
    const { container } = render(<ProjectHours api={api} projectId="p1" today="2026-12-11" />);
    const table = await screen.findByRole("table", { name: "Hours booked to this project" });
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(screen.getByText("4.5 h in total")).toBeTruthy();
    expect(calls[0]!.search).toBe("?from=2026-12-01&to=2026-12-31");
    expect(await axeViolations(container)).toEqual([]);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Previous month" }));
    await screen.findByText("November 2026");
    expect(calls.at(-1)!.search).toBe("?from=2026-11-01&to=2026-11-30");
  });

  it("queries an entry: only where the API allows, with a note, and says when the week went back", async () => {
    const { api, calls } = server();
    const user = userEvent.setup();
    render(<ProjectHours api={api} projectId="p1" today="2026-12-11" />);
    await screen.findByRole("table", { name: "Hours booked to this project" });
    expect(screen.queryByRole("button", { name: "Query Release notes" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Query Fix GST rounding on split-tender payments" }));
    const dialog = await screen.findByRole("dialog", { name: "Query Asha A's entry" });
    await user.click(within(dialog).getByRole("button", { name: "Send question" }));
    expect(within(dialog).getByText("Write a question of 3 to 1,000 characters.")).toBeTruthy();
    await user.type(within(dialog).getByLabelText("Question"), "Which ticket is the review?");
    await user.click(within(dialog).getByRole("button", { name: "Send question" }));
    // The outcome is a toast (D-68): its title names it, the sentence says what happened.
    expect((await screen.findByRole("status", { name: "Question sent" })).textContent).toContain("Question sent to Asha A. Their week went back to them to fix.");
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ note: "Which ticket is the review?" });
  });

  it("says when nothing is booked", async () => {
    const { api } = server([]);
    render(<ProjectHours api={api} projectId="p1" today="2026-12-11" />);
    expect(await screen.findByText("No hours booked to this project in December 2026.")).toBeTruthy();
  });
});
