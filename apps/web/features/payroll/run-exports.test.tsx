// The run page's register and journal (PAY-010, PAY-011; owner decision D-08, Z-09b3b): offered
// once the run is approved and only with payroll.reports.export, made by the API as a private
// export file of the person who asked, and opened through its short link. The files' columns and
// checks are the API's (internal/payroll/payroll_csv_test.go, moved from register.test.tsx and
// journal.test.tsx).
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { PayrollRunPage } from "./run";

const totals = { employees: 2, gross: "150000.00", deductions: "6400.00", net: "143600.00", employerContributions: "6500.00", held: 1, heldNet: "46800.00" };
const run = (status: string) => ({
  id: "r1", period: "2026-11", payDate: "2026-11-30", status, computedAt: "2026-11-27T08:00:00Z", computedBy: "Payroll",
  youComputed: false, approvedAt: status === "computed" ? null : "2026-11-28T09:00:00Z", approvedBy: status === "computed" ? null : "Checker",
  disbursedAt: null, disbursedBy: null, totals,
});
const made = (fileName: string) => ({ exportId: "x1", fileId: "f1", fileName, rows: 3, expiresAt: "2026-12-21T09:00:00Z" });

function page(status: string, reply: [number, unknown?], canExportReports = true) {
  const opened: string[] = [];
  const { api, calls } = routedApi((c) => {
    if (c.url === "/payroll/runs/r1" && c.method === "GET")
      return [200, { ...run(status), problems: [], inputsChanged: [], counts: { lop: 1, joiners: 0, leavers: 0, held: 1, noSalary: 0, variable: 1 }, statutory: [] }];
    if (c.url === "/payroll/runs/r1/lines") return [200, { data: [] }];
    if (c.url === "/payroll/reports/exports" && c.method === "POST") return reply;
    if (c.url === "/files/f1/download-link") return [200, { url: "https://files.example/f1", expiresAt: "2026-12-20T09:05:00Z" }];
    return [404];
  });
  const view = render(
    <PayrollRunPage api={api} runId="r1" canManage={false} canApprove={false} canExportReports={canExportReports} openUrl={(u) => opened.push(u)} />,
  );
  return { calls, opened, ...view };
}

describe.each([
  ["register", "Register", "payroll-register-2026-11.csv"],
  ["journal", "Journal", "payroll-journal-2026-11.csv"],
] as const)("the run page's %s button", (report, word, name) => {
  const button = `${word} (CSV download)`;

  it("asks the API for the file and opens it", async () => {
    const { container, calls, opened } = page("approved", [200, made(name)]);
    await userEvent.click(await screen.findByRole("button", { name: button }));
    expect(await screen.findByText(`${word} saved as ${name}: 3 rows. Only you can download it; it is deleted after 24 hours.`)).toBeTruthy();
    const asked = calls.find((c) => c.url === "/payroll/reports/exports");
    expect(asked?.body).toEqual({ report, runId: "r1" });
    expect(calls.some((c) => c.url === "/payroll/runs/r1/register")).toBe(false);
    expect(opened).toEqual(["https://files.example/f1"]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("is not offered before approval", async () => {
    page("computed", [409, { code: "not_approved" }]);
    expect(await screen.findByRole("heading", { name: "November 2026 payroll" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: new RegExp(word) })).toBeNull();
  });

  it("is not offered without the export permission", async () => {
    page("approved", [200, made(name)], false);
    expect(await screen.findByRole("heading", { name: "November 2026 payroll" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: new RegExp(word) })).toBeNull();
  });

  it.each([
    [409, { code: "not_approved" }, `The ${report} is ready once the run is approved.`],
    [409, { code: "export_limit" }, "You have reached today's export limit. Try again tomorrow."],
    [409, { code: "export_running" }, "Another export is running in your company. Try again when it finishes."],
    [422, { code: "validation_failed", errors: [{ pointer: "", code: "too_many_rows", message: "x" }] }, "This table has more than 100,000 lines, over the export row limit. Ask the platform operator to raise the limit, then export again."],
    [403, { code: "forbidden" }, "You need the payroll reports export permission to export. Ask an administrator."],
  ] as const)("says why when the API answers %i, and opens nothing", async (status, body, words) => {
    const { opened } = page("approved", [status, body]);
    await userEvent.click(await screen.findByRole("button", { name: button }));
    expect(await screen.findByText(words, { exact: false })).toBeTruthy();
    expect(opened).toEqual([]);
  });
});
