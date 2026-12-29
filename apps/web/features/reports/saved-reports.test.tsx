// Saved reports (IMP-181; RPT-002): the list, one saved report run under the viewer, the audited
// export, the owner's schedule, change and delete, and saving from the reports screen, against the
// fake API.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { Reports } from "./reports";
import { SavedReportView, SavedReportsList } from "./saved-reports";
import {
  ordinal,
  periodLabel,
  scheduleLabel,
} from "./saved-reports-client";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const team = { id: "r1", name: "Report team" };
const asha = { id: "u1", displayName: "Asha Raman" };
const ravi = { id: "u2", displayName: "Ravi Kumar" };
const base = {
  id: "s1",
  name: "Monthly headcount",
  reportKey: "headcount",
  period: "last_month",
  from: null,
  to: null,
  branch: { id: "b1", name: "Chennai head office" },
  department: null,
  owner: asha,
  mine: true,
  sharedWith: [team],
  schedule: null,
  createdAt: "2026-12-16T05:00:00Z",
  updatedAt: "2026-12-16T05:00:00Z",
  version: '"1"',
};
const scheduled = {
  ...base,
  schedule: {
    cadence: "monthly",
    weekday: null,
    dayOfMonth: 1,
    sendTime: "09:00",
    nextRunOn: "2027-01-01",
    lastSentAt: null,
    recipients: [asha, ravi],
  },
};
const shared = {
  ...base,
  id: "s2",
  name: "Leave this year",
  reportKey: "leave",
  period: "this_financial_year",
  branch: null,
  owner: ravi,
  mine: false,
  sharedWith: [team],
  schedule: { ...scheduled.schedule, recipients: null },
};
const run = {
  savedReport: base,
  from: "2026-11-01",
  to: "2026-11-30",
  headcount: {
    on: "2026-11-30",
    total: 4,
    rows: [{ branch: base.branch, department: null, total: 4 }],
  },
  movement: null,
  leave: null,
  attendance: null,
  timesheets: null,
};

describe("saved report helpers", () => {
  it("says the period and schedule in words", () => {
    expect(periodLabel({ ...base, period: "last_month" } as never)).toBe(
      "Last month",
    );
    expect(
      periodLabel({
        ...base,
        reportKey: "leave",
        period: "fixed_dates",
        from: "2026-04-01",
        to: "2026-10-31",
      } as never),
    ).toBe("1 Apr 2026 to 31 Oct 2026");
    expect(ordinal(1)).toBe("1st");
    expect(ordinal(22)).toBe("22nd");
    expect(ordinal(13)).toBe("13th");
    expect(scheduleLabel(scheduled.schedule as never)).toBe(
      "Monthly on the 1st at 09:00",
    );
    expect(
      scheduleLabel({
        cadence: "weekly",
        weekday: 5,
        dayOfMonth: null,
        sendTime: "08:30",
      } as never),
    ).toBe("Every Friday at 08:30");
  });
});

describe("SavedReportsList", () => {
  it("lists own and shared reports, and says schedules wait for email", async () => {
    const { api } = routedApi(() => [
      200,
      { data: [scheduled, shared], roles: [team], emailReady: false },
    ]);
    const { container } = render(<SavedReportsList api={api} />);
    const table = await screen.findByRole("table", { name: "Saved reports" });
    const rows = within(table).getAllByRole("row");
    expect(rows[1]!.textContent).toContain("Monthly headcount");
    expect(rows[1]!.textContent).toContain("You");
    expect(rows[1]!.textContent).toContain("Monthly on the 1st at 09:00");
    expect(rows[2]!.textContent).toContain("Ravi Kumar");
    expect(rows[2]!.textContent).toContain("This financial year so far");
    expect(
      within(table)
        .getByRole("link", { name: "Leave this year" })
        .getAttribute("href"),
    ).toBe("/reports/saved/s2");
    expect(screen.getByRole("status").textContent).toContain(
      "does not send email yet",
    );
    expect(await axeViolations(container)).toEqual([]);
  });

  it("points to the reports when there are none", async () => {
    const { api } = routedApi(() => [
      200,
      { data: [], roles: [], emailReady: true },
    ]);
    render(<SavedReportsList api={api} />);
    expect(await screen.findByText("No saved reports yet")).toBeTruthy();
  });
});

describe("SavedReportView", () => {
  const exported = {
    exportId: "x1",
    fileId: "f1",
    fileName: "headcount-2026-11-30.csv",
    rows: 1,
    expiresAt: "2026-12-21T10:00:00Z",
  };
  function routes(
    saved: object,
    runReply: [number, unknown?] = [200, run],
    exportReply: [number, unknown?] = [200, exported],
  ) {
    return routedApi((c) => {
      if (c.url === "/reports/saved/s1" && c.method === "GET")
        return [200, saved, { etag: '"1"' }];
      if (c.url === "/reports/saved/s1/run") return runReply;
      if (c.url === "/reports/saved/s1/export") return exportReply;
      if (c.url === "/files/f1/download-link")
        return [200, { url: "https://files.example/f1?sig=1", expiresAt: "2026-12-20T10:05:00Z" }];
      if (c.url === "/reports/saved/s1/audience")
        return [200, { data: [asha, ravi] }];
      if (c.url === "/reports/saved/s1/schedule" && c.method === "PUT")
        return [200, scheduled];
      if (c.url === "/reports/saved") return [200, { data: [], roles: [team], emailReady: true }];
      return [500];
    });
  }

  it("runs it under the viewer and exports through the API", async () => {
    const { api, calls } = routes(base);
    const openUrl = vi.fn();
    const { container } = render(
      <SavedReportView api={api} id="s1" onDeleted={() => {}} openUrl={openUrl} />,
    );
    expect(
      await screen.findByRole("heading", { name: "Headcount: 4" }),
    ).toBeTruthy();
    expect(screen.getByText(/Run now for 30 Nov 2026/)).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Monthly headcount" }),
    ).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    expect(
      calls.some(
        (c) => c.url === "/reports/saved/s1/export" && c.method === "POST",
      ),
    ).toBe(true);
    // D-08: the export is a private file of the viewer's, downloaded through a short link.
    await waitFor(() =>
      expect(openUrl).toHaveBeenCalledWith("https://files.example/f1?sig=1"),
    );
    expect(
      screen.getByText(
        "Exported 1 row. Only you can download it; it is deleted after 24 hours.",
      ),
    ).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Download again" }));
    expect(openUrl).toHaveBeenCalledTimes(2);
  });

  it.each([
    [[409, { code: "export_running" }], "Another export is running in your company. Try again when it finishes."],
    [[409, { code: "export_limit" }], "You have reached today's export limit. Try again tomorrow."],
    [
      [422, { code: "validation_failed", errors: [{ pointer: "", code: "too_many_rows", message: "x" }] }],
      "This report has more than 100,000 rows. Choose a shorter period and export again.",
    ],
    [[403, { code: "forbidden" }], "You need the report export permission to export. Ask an administrator."],
  ] as [[number, unknown], string][])("explains a refused export (%j)", async (reply, message) => {
    const { api } = routes(base, [200, run], reply);
    const openUrl = vi.fn();
    render(<SavedReportView api={api} id="s1" onDeleted={() => {}} openUrl={openUrl} />);
    await userEvent.click(await screen.findByRole("button", { name: "Export CSV" }));
    expect((await screen.findByRole("alert")).textContent).toBe(message);
    expect(openUrl).not.toHaveBeenCalled();
  });

  it("says so when the viewer cannot run it, and hides the owner's actions", async () => {
    const { api } = routes({ ...base, mine: false, owner: ravi }, [
      403,
      { code: "forbidden" },
    ]);
    render(<SavedReportView api={api} id="s1" onDeleted={() => {}} />);
    expect(
      await screen.findByText("You can't run this report"),
    ).toBeTruthy();
    expect(screen.getByText("Saved by Ravi Kumar · Shared with Report team")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Schedule" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
  });

  it("schedules it for people who can open it", async () => {
    const { api, calls } = routes(base);
    render(<SavedReportView api={api} id="s1" onDeleted={() => {}} />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Schedule" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("heading", {
        name: "Schedule · Monthly headcount",
      }),
    ).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("button", { name: "Schedule" }));
    expect(within(dialog).getByText("Choose at least one person.")).toBeTruthy();
    // UX-E-422: the cadence is a chip radio group.
    const often = within(dialog).getByRole("radiogroup", { name: "How often" });
    expect(within(often).getByRole("radio", { name: "Monthly" }).getAttribute("aria-checked")).toBe("true");
    await userEvent.click(within(often).getByRole("radio", { name: "Weekly" }));
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Send on/), "5");
    await userEvent.click(await within(dialog).findByLabelText("Ravi Kumar"));
    await userEvent.click(within(dialog).getByRole("button", { name: "Schedule" }));
    const put = calls.find(
      (c) => c.url === "/reports/saved/s1/schedule" && c.method === "PUT",
    );
    // Z-40e1 (owner decision D-30 (2)) added attachFormat: null is a link only, as before.
    expect(put?.body).toEqual({
      cadence: "weekly",
      weekday: 5,
      dayOfMonth: null,
      sendTime: "09:00",
      recipientIds: ["u2"],
      attachFormat: null,
    });
    expect(await screen.findByText("Report scheduled.")).toBeTruthy();
  });
});

describe("Saving from the reports screen", () => {
  it("saves the report on screen with its dates, filters and roles", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/branches")
        return [
          200,
          {
            data: [
              {
                id: "b1",
                name: "Chennai head office",
                code: "HQ",
                city: "Chennai",
                state: "Tamil Nadu",
                status: "active",
                version: "1",
              },
            ],
          },
        ];
      if (c.url === "/departments") return [200, { data: [] }];
      if (c.url === "/reports/headcount")
        return [200, { on: "2026-12-12", total: 0, rows: [] }];
      if (c.url === "/reports/saved" && c.method === "GET")
        return [200, { data: [], roles: [team], emailReady: true }];
      if (c.url === "/reports/saved" && c.method === "POST") {
        const body = c.body as { name: string };
        return body.name === "Taken"
          ? [409, { code: "name_taken" }]
          : [201, { ...base, name: body.name }];
      }
      return [500];
    });
    render(<Reports api={api} today="2026-12-12" available={["headcount"]} />);
    await screen.findByRole("option", { name: "Chennai head office" });
    await userEvent.selectOptions(screen.getByLabelText(/^Branch/), "b1");
    await userEvent.click(
      screen.getByRole("button", { name: "Save this report" }),
    );
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/^Name/), "Taken");
    await userEvent.click(await within(dialog).findByLabelText("Report team"));
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Save report" }),
    );
    expect(
      await within(dialog).findByText(
        "You already have a saved report with this name.",
      ),
    ).toBeTruthy();
    const name = within(dialog).getByLabelText(/^Name/);
    await userEvent.clear(name);
    await userEvent.type(name, "HQ today");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Save report" }),
    );
    expect((await screen.findByRole("status")).textContent).toContain(
      "Saved as “HQ today”.",
    );
    const post = calls.filter(
      (c) => c.url === "/reports/saved" && c.method === "POST",
    );
    expect(post[1]!.body).toEqual({
      name: "HQ today",
      reportKey: "headcount",
      period: "fixed_dates",
      from: "2026-12-12",
      to: "2026-12-12",
      branchId: "b1",
      departmentId: null,
      sharedRoleIds: ["r1"],
    });
    expect(post[1]!.headers.get("Idempotency-Key")).toBeTruthy();
  });
});
