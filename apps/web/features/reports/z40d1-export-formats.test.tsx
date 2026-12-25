// Z-40d1 (owner decision D-24 (7)): reports export as CSV, Excel or PDF, made by the API (D-08). CSV
// is the default and sends no format, so a CSV export asks exactly what it asked before.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { primaryClass } from "@/components/app/kit";
import { axeViolations } from "@/test/axe";
import { Reports } from "./reports";
import { exportSaved } from "./saved-reports-client";

const LEAVE = {
  from: "2026-12-01",
  to: "2026-12-23",
  rows: [{ leaveType: { id: "t1", code: "CL", name: "Casual leave", paid: true }, approvedDays: 3, approvedRequests: 2, pendingRequests: 0, people: 2 }],
};
const MADE = { exportId: "x1", fileId: "f1", fileName: "leave.xlsx", rows: 1, expiresAt: "2026-12-24T10:00:00Z" };

function api() {
  return routedApi((c) => {
    if (c.url === "/branches" || c.url === "/departments") return [200, { data: [] }];
    if (c.url === "/reports/leave") return [200, LEAVE];
    if (c.url === "/reports/exports" || c.url === "/reports/saved/s1/export") return [200, MADE];
    if (c.url === "/files/f1/download-link") return [200, { url: "https://files.example/f1?sig=1", expiresAt: "2026-12-23T10:05:00Z" }];
    return [404];
  });
}

describe("export formats", () => {
  it("exports the report on screen as CSV, Excel or PDF, one button each", async () => {
    const { api: a, calls } = api();
    const openUrl = vi.fn();
    const { container } = render(<Reports api={a} today="2026-12-23" available={["leave"]} canExport openUrl={openUrl} />);
    await screen.findByRole("table", { name: "Leave by type" });
    const exports = () => calls.filter((c) => c.url === "/reports/exports").map((c) => c.body as Record<string, unknown>);

    await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    expect(exports()[0]).not.toHaveProperty("format");

    // UX-E-418: one button per format, no file type select.
    expect(screen.queryByLabelText("File type")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Export Excel" }));
    expect(exports()[1]).toMatchObject({ report: "leave", from: "2026-01-01", to: "2026-12-23", format: "xlsx" });

    await userEvent.click(screen.getByRole("button", { name: "Export PDF" }));
    expect(exports()[2]).toMatchObject({ format: "pdf" });
    expect(openUrl).toHaveBeenCalledTimes(3);
    expect(await axeViolations(container)).toEqual([]);
  });

  // UX-E-418 (Reports.dc.html L1317-1321): CSV, Excel and PDF in that order, Excel the primary button.
  it("draws Excel as the one primary export button", async () => {
    render(<Reports api={api().api} today="2026-12-23" available={["leave"]} canExport openUrl={() => {}} />);
    await screen.findByRole("table", { name: "Leave by type" });
    const buttons = within(screen.getByRole("group", { name: "Export" })).getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual(["Export CSV", "Export Excel", "Export PDF"]);
    expect(buttons.map((b) => b.className === primaryClass)).toEqual([false, true, false]);
  });

  it("asks for a saved report's export in a format, CSV sending none", async () => {
    const { api: a, calls } = api();
    await exportSaved(a, "s1");
    await exportSaved(a, "s1", "pdf");
    expect(calls.map((c) => c.search)).toEqual(["", "?format=pdf"]);
  });
});
