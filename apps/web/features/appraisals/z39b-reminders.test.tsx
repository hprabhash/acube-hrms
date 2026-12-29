// Z-39b (KL-166): appraisal reminders. HR reminds those a cycle waits for from the cycle page, once a
// day per kind, and sees when they and the automatic reminders last went; the settings hold the days
// before each due date. Against the fake API. Fictional data.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { AppraisalSettingsPage } from "./appraisal-settings";
import { HrAppraisalCycle } from "./hr-appraisals";
import { reminderDaysError } from "./appraisals-client";

const LABELS = ["Not met", "Partly met", "Met", "Exceeded", "Far exceeded"];
const cycle = { id: "c1", year: 2026, periodStart: "2026-01-01", periodEnd: "2026-12-31", selfReviewEnabled: true, selfReviewDue: "2027-01-15",
  managerReviewDue: "2027-01-31", ratingLabels: LABELS, minServiceDays: 90, status: "open", openedAt: "2026-12-17T09:00:00Z", closedAt: null, version: '"1"' };
const counts = { total: 5, selfReview: 3, managerReview: 1, hrReview: 1, signedOff: 0 };

describe("reminder rules", () => {
  it("checks the days", () => {
    expect(reminderDaysError("3")).toBeUndefined();
    expect(reminderDaysError("0")).toBeUndefined();
    expect(reminderDaysError("31")).toBe("Choose 0 to 30 days.");
  });
});

describe("HR's cycle", () => {
  it("reminds the people waiting, once a day", async () => {
    const reminded = { selfReview: null, rating: "2026-12-22", autoSelfReview: "2026-12-20", autoRating: null };
    const { api, calls } = routedApi((c) => {
      if (c.url === "/hr/appraisal-cycles/c1") return [200, { cycle, counts, appraisals: [], reminded }, { etag: '"1"' }];
      if (c.url === "/hr/appraisal-cycles/c1/remind") return [200, { kind: "self_review", reminded: 3 }];
      if (c.url === "/policy-settings") return [200, { data: [] }];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<HrAppraisalCycle api={api} cycleId="c1" manage today="2026-12-22" />);
    const region = await screen.findByRole("region", { name: "Reminders" });
    expect(within(region).getByText(/Reminded automatically on 20 Dec 2026/)).toBeTruthy();
    expect(within(region).getByText(/You or another HR person reminded them today/)).toBeTruthy();
    expect((within(region).getByRole("button", { name: "Remind appraisers" }) as HTMLButtonElement).disabled).toBe(true);
    expect(await axeViolations(container)).toEqual([]);
    await user.click(within(region).getByRole("button", { name: "Remind 3 waiting for a self-review" }));
    expect((await screen.findByRole("status", { name: "Reminders sent" })).textContent).toContain("3 people are reminded.");
    expect(calls.find((c) => c.url === "/hr/appraisal-cycles/c1/remind")?.body).toEqual({ kind: "self_review" });
  });
});

describe("the settings", () => {
  it("sets the reminder days", async () => {
    const SETTINGS = { ratingLabels: LABELS, selfReviewEnabled: true, selfReviewDays: 14, managerReviewDays: 14, minServiceDays: 90, reminderDays: 3, source: "x", version: '"100"' };
    const { api, calls } = routedApi((c) => {
      if (c.url === "/appraisal-settings" && c.method === "GET") return [200, SETTINGS, { etag: '"100"' }];
      if (c.url === "/appraisal-settings") return [200, { ...SETTINGS, reminderDays: 5 }, { etag: '"101"' }];
      if (c.url === "/policy-settings") return [200, { data: [] }];
      return [500];
    });
    const user = userEvent.setup();
    render(<AppraisalSettingsPage api={api} />);
    const field = await screen.findByLabelText("Reminder (days before each due date)");
    await user.clear(field);
    await user.type(field, "5");
    await user.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findByText(/Saved as a new version/)).toBeTruthy();
    expect((calls.find((c) => c.method === "PUT")?.body as { reminderDays: number }).reminderDays).toBe(5);
  });
});
