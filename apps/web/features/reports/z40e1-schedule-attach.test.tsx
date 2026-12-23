// Z-40e1 (owner decision D-30 (2)): a schedule of an aggregate report may attach a CSV, Excel or PDF
// file once the company allows it; otherwise it is a link only. The org admin's switch lives in the
// notification settings. Fictional data only.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { NotificationSettingsForm } from "@/features/notifications/notification-settings";
import { settings } from "@/features/notifications/test-fixtures";
import { ScheduleDialog } from "./saved-reports";
import type { SavedReport } from "./saved-reports-client";

const asha = { id: "u1", displayName: "Asha Raman" };
const report = {
  id: "s1", name: "Monthly headcount", reportKey: "headcount", period: "last_month", from: null, to: null,
  branch: null, department: null, owner: asha, mine: true, sharedWith: [],
  schedule: { cadence: "monthly", weekday: null, dayOfMonth: 1, sendTime: "09:00", nextRunOn: "2027-01-01", lastSentAt: null, attachFormat: null, recipients: [asha] },
  createdAt: "2026-12-16T05:00:00Z", updatedAt: "2026-12-16T05:00:00Z", version: '"1"',
} as SavedReport;

function schedule(attachable: boolean) {
  return routedApi((c) => {
    if (c.url === "/reports/saved/s1/audience") return [200, { data: [asha], attachable }];
    if (c.url === "/reports/saved/s1/schedule" && c.method === "PUT") return [200, report];
    return [500];
  });
}

describe("schedule attachments", () => {
  it("offers a file for an aggregate report while the company allows it", async () => {
    const { api, calls } = schedule(true);
    const { container } = render(<ScheduleDialog api={api} s={report} onClose={() => {}} onSaved={() => {}} />);
    const file = (await screen.findByRole("combobox", { name: "Attach a file" })) as HTMLSelectElement;
    expect(Array.from(file.options).map((o) => o.text)).toEqual(["No file, a link only", "CSV", "Excel workbook", "PDF"]);
    // Z-92a2 (owner decision D-40): the hint says who gets the file and who only the link.
    const hintId = (file.getAttribute("aria-describedby") ?? "").split(" ")[0] ?? "";
    expect(document.getElementById(hintId)?.textContent).toBe(
      "Made for each recipient under their own access when it is sent. Recipients who must use two-step verification, or who may not export reports, get the link only.",
    );
    await userEvent.selectOptions(file, "xlsx");
    await userEvent.click(screen.getByRole("button", { name: "Schedule" }));
    expect((calls.find((c) => c.method === "PUT")!.body as { attachFormat: unknown }).attachFormat).toBe("xlsx");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("is a link only otherwise", async () => {
    const { api, calls } = schedule(false);
    render(<ScheduleDialog api={api} s={report} onClose={() => {}} onSaved={() => {}} />);
    expect(await screen.findByText("Asha Raman")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Attach a file" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Schedule" }));
    expect((calls.find((c) => c.method === "PUT")!.body as { attachFormat: unknown }).attachFormat).toBeNull();
  });

  it("lets an org admin switch attachments on, saving only that", async () => {
    const { api, calls } = routedApi((c) =>
      c.url !== "/notification-settings" ? [500] : c.method === "PUT" ? [200, settings({ reportAttachments: true })] : [200, settings()],
    );
    render(<NotificationSettingsForm api={api} />);
    const sw = await screen.findByRole("switch", { name: "Attach files to scheduled report emails" });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    await userEvent.click(sw);
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByRole("status", { name: "Notification settings saved" })).toBeTruthy();
    expect(calls.find((c) => c.method === "PUT")!.body).toEqual({ reportAttachments: true });
    expect(screen.getByRole("switch", { name: "Attach files to scheduled report emails" }).getAttribute("aria-checked")).toBe("true");
  });
});
