// The attendance export (Z-32d; owner decisions D-08, D-22b (8)): HR asks the API for a month's
// attendance as a private CSV file and opens it. Fictional data.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { AttendanceExport } from "./attendance-export";

describe("AttendanceExport", () => {
  it("exports the chosen month and opens the file", async () => {
    const opened: string[] = [];
    const { api, calls } = routedApi((c) => {
      if (c.url === "/attendance/exports") return [200, { exportId: "x1", fileId: "f1", fileName: "attendance-2026-11.csv", rows: 420, expiresAt: "2026-12-22T09:00:00Z" }];
      if (c.url === "/files/f1/download-link") return [200, { url: "https://files.example/f1", expiresAt: "2026-12-22T09:05:00Z" }];
      return [404, {}];
    });
    const user = userEvent.setup();
    const { container } = render(<AttendanceExport api={api} today="2026-12-22" openUrl={(u) => opened.push(u)} />);
    const month = screen.getByLabelText("Month") as HTMLSelectElement;
    // Last month by default (its days are complete); the current month and the 12 before it.
    expect(month.value).toBe("2026-11");
    expect(Array.from(month.options).map((o) => o.value).slice(0, 3)).toEqual(["2026-12", "2026-11", "2026-10"]);
    expect(month.options).toHaveLength(13);
    expect(screen.getByText(/one row per person and day/i)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Export CSV" }));
    await screen.findByText(/420/);
    expect(calls.find((c) => c.url === "/attendance/exports")?.body).toEqual({ month: "2026-11" });
    expect(opened).toEqual(["https://files.example/f1"]);
  });

  it("explains a refusal", async () => {
    const { api } = routedApi(() => [409, { code: "export_running" }]);
    const user = userEvent.setup();
    render(<AttendanceExport api={api} today="2026-12-22" openUrl={() => undefined} />);
    await user.click(screen.getByRole("button", { name: "Export CSV" }));
    expect(await screen.findByText(/another export/i)).toBeTruthy();
  });
});
