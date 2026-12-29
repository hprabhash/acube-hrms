// The list exports (owner decisions D-75, D-08): a header's Export makes the list into a private
// CSV file of the person who asked and opens it; one toast goes from loading to what happened; the
// button keeps its label and size while it works. Fictional data.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { LIST_EXPORTS, ListExportButton } from "./list-export";

const made = {
  exportId: "x1",
  fileId: "f1",
  fileName: "employee-directory.csv",
  rows: 42,
  expiresAt: "2026-12-27T09:00:00Z",
};

describe("ListExportButton", () => {
  it("names the list exports by their endpoints, the cycle's ratings last (D-78 (7))", () => {
    expect(Object.values(LIST_EXPORTS).map((x) => x.path)).toEqual([
      "/employees/exports",
      "/me/attendance/exports",
      "/me/project-hours/exports",
      "/payroll/tax-declarations/exports",
      "/payroll/reimbursements/exports",
      "/payroll/loans/exports",
      "/asset-requests/exports",
      "/hr/appraisal-cycles/{cycleId}/exports",
    ]);
  });

  it("exports the list, opens the file and says so in one toast, with Download again", async () => {
    const opened: string[] = [];
    let release: () => void = () => undefined;
    const held = new Promise<void>((r) => (release = r));
    const { api, calls } = routedApi(async (c) => {
      if (c.url === "/me/attendance/exports") {
        await held;
        return [200, made];
      }
      if (c.url === "/files/f1/download-link")
        return [
          200,
          {
            url: "https://files.example/f1",
            expiresAt: "2026-12-27T09:05:00Z",
          },
        ];
      return [404, {}];
    });
    const user = userEvent.setup();
    render(
      <ListExportButton
        api={api}
        kind="myAttendance"
        body={{ month: "2026-11" }}
        label="Download report"
        openUrl={(u) => opened.push(u)}
      />,
    );
    const button = screen.getByRole("button", { name: "Download report" });
    await user.click(button);
    // Working: the same button, busy, with its label; the toaster says it is exporting.
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(button.textContent).toBe("Download report");
    expect(
      await screen.findByRole("status", { name: "Exporting…" }),
    ).toBeTruthy();
    release();
    const done = await screen.findByRole("status", {
      name: "Exported 42 rows",
    });
    expect(screen.queryByRole("status", { name: "Exporting…" })).toBeNull();
    expect(calls.find((c) => c.url === "/me/attendance/exports")?.body).toEqual(
      { month: "2026-11" },
    );
    expect(opened).toEqual(["https://files.example/f1"]);
    expect(button.getAttribute("aria-busy")).toBeNull();
    await user.click(
      within(done).getByRole("button", { name: "Download again" }),
    );
    await screen.findByRole("status", { name: "Exported 42 rows" });
    expect(opened).toHaveLength(2);
  });

  it("says why an export was refused: no permission, or another export running", async () => {
    const { api } = routedApi((c) =>
      c.url === "/employees/exports"
        ? [403, { code: "forbidden" }]
        : [409, { code: "export_running" }],
    );
    const user = userEvent.setup();
    render(
      <>
        <ListExportButton
          api={api}
          kind="directory"
          ghost
          openUrl={() => undefined}
        />
        <ListExportButton
          api={api}
          kind="assetRequests"
          label="Export requests"
          openUrl={() => undefined}
        />
      </>,
    );
    await user.click(screen.getByRole("button", { name: "Export" }));
    const refused = await screen.findByRole("alert", {
      name: "Couldn't export",
    });
    expect(refused.textContent).toMatch(/directory export permission/);
    await user.click(screen.getByRole("button", { name: "Export requests" }));
    expect(await screen.findByText(/another export/i)).toBeTruthy();
  });

  it("says when the file cannot be opened", async () => {
    const { api } = routedApi((c) =>
      c.url === "/payroll/loans/exports" ? [200, made] : [404, {}],
    );
    const user = userEvent.setup();
    render(
      <ListExportButton
        api={api}
        kind="loanSchedule"
        label="Export recovery schedule"
        openUrl={() => undefined}
      />,
    );
    await user.click(
      screen.getByRole("button", { name: "Export recovery schedule" }),
    );
    const failed = await screen.findByRole("alert", {
      name: "Couldn't open the export",
    });
    expect(failed.textContent).toMatch(/deleted/);
  });
});
