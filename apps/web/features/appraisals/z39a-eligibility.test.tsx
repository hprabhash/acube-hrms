// Z-39a (owner decision D-31; KL-165): who an appraisal cycle includes. HR sees probation and notice
// on each row, removes someone with a reason and adds them back, adds someone the cycle left out, and
// sets the minimum service; the appraiser sees the probation badge. Against the fake API. Fictional.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { AppraisalSettingsPage } from "./appraisal-settings";
import { HrAppraisalCycle } from "./hr-appraisals";
import { TeamAppraisals } from "./team-appraisals";
import { minServiceError, reasonError } from "./appraisals-client";

const LABELS = ["Not met", "Partly met", "Met", "Exceeded", "Far exceeded"];
const cycle = { id: "c1", year: 2026, periodStart: "2026-01-01", periodEnd: "2026-12-31", selfReviewEnabled: true, selfReviewDue: "2027-01-15",
  managerReviewDue: "2027-01-31", ratingLabels: LABELS, minServiceDays: 90, status: "open", openedAt: "2026-12-17T09:00:00Z", closedAt: null, version: '"1"' };
const asha = { employeeId: "e1", employeeCode: "ATS-000001", name: "Asha A", department: "Engineering" };
const prem = { employeeId: "e2", employeeCode: "ATS-000002", name: "Prem P", department: null };
const omar = { employeeId: "e3", employeeCode: "ATS-000003", name: "Omar O", department: null };
const mohan = { employeeId: "e9", employeeCode: "ATS-000042", name: "Mohan M", department: "Engineering" };
const row = (over: Record<string, unknown>) => ({
  id: "a1", employee: asha, appraiser: mohan, stage: "self_review", selfSubmittedAt: null, signedOffAt: null, onProbation: false, onNotice: false,
  addedReason: null, removed: null, canSignOff: false, canChangeAppraiser: true, canRemove: true, appraiserCannotSignIn: false, ...over,
});
const counts = { total: 2, selfReview: 2, managerReview: 0, hrReview: 0, signedOff: 0 };

describe("eligibility rules", () => {
  it("checks a reason and the minimum service", () => {
    expect(reasonError("  ")).toBe("Give a reason.");
    expect(reasonError("x".repeat(501))).toBe("Keep the reason to 500 characters.");
    expect(reasonError("On long leave")).toBeUndefined();
    expect(minServiceError("90")).toBeUndefined();
    expect(minServiceError("0")).toBeUndefined();
    expect(minServiceError("366")).toBe("Choose 0 to 365 days.");
  });
});

describe("HR's cycle", () => {
  it("marks probation and notice, removes with a reason and adds back", async () => {
    let rows: Record<string, unknown>[] = [
      row({}),
      row({ id: "a2", employee: prem, onProbation: true }),
      row({ id: "a3", employee: omar, onNotice: true, addedReason: "Serving notice until March" }),
    ];
    const { api, calls } = routedApi((c) => {
      if (c.url === "/hr/appraisal-cycles/c1") return [200, { cycle, counts, appraisals: rows }, { etag: '"1"' }];
      if (c.url === "/hr/appraisals/a2/remove") {
        rows = rows.map((r) => (r.id === "a2" ? { ...r, removed: { at: "2026-12-22T10:00:00Z", reason: "On long leave", by: "Hema H" }, canRemove: false, canChangeAppraiser: false } : r));
        return [200, rows[1]];
      }
      if (c.url === "/hr/appraisal-cycles/c1/people") {
        rows = rows.map((r) => (r.id === "a2" ? { ...r, removed: null, addedReason: "Back early", canRemove: true } : r));
        return [200, rows[1]];
      }
      if (c.url === "/policy-settings") return [200, { data: [] }];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<HrAppraisalCycle api={api} cycleId="c1" manage />);
    const table = await screen.findByRole("region", { name: "Appraisals table" });
    expect(screen.getByText(/Minimum service 90 days/)).toBeTruthy();
    expect(within(table).getByText("Probation")).toBeTruthy();
    expect(within(table).getByText("Serving notice")).toBeTruthy();
    expect(within(table).getByText("Added by HR: Serving notice until March")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(within(table).getByRole("button", { name: "Remove Prem P from the cycle" }));
    let dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Remove" }));
    expect(within(dialog).getByText("Give a reason.")).toBeTruthy();
    await user.type(within(dialog).getByLabelText("Reason"), "On long leave");
    await user.click(within(dialog).getByRole("button", { name: "Remove" }));
    expect((await screen.findByRole("status", { name: "Removed from the cycle" })).textContent).toContain("Prem P is out of the cycle. Their appraisal is kept.");
    expect(calls.find((c) => c.url === "/hr/appraisals/a2/remove")?.body).toEqual({ reason: "On long leave" });
    expect(await within(table).findByText("Removed: On long leave")).toBeTruthy();

    await user.click(within(table).getByRole("button", { name: "Add Prem P back" }));
    dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Reason"), "Back early");
    await user.click(within(dialog).getByRole("button", { name: "Add back" }));
    expect((await screen.findByRole("status", { name: "Added back" })).textContent).toContain("Prem P is in the cycle again.");
    expect(calls.find((c) => c.url === "/hr/appraisal-cycles/c1/people")?.body).toEqual({ employeeId: "e2", reason: "Back early" });
  });
});

describe("the appraiser", () => {
  it("sees the probation badge", async () => {
    const appraisal = { id: "a2", cycle, employee: prem, appraiser: mohan, stage: "self_review", selfReview: null, selfSubmittedAt: null, rating: null,
      signedOffAt: null, signedOffBy: null, onProbation: true, canSelfReview: false, canRate: false, canSignOff: false, canChangeAppraiser: false, appraiserCannotSignIn: false };
    const { api } = routedApi((c) => (c.url === "/team/appraisals" ? [200, { data: [appraisal] }] : [500]));
    render(<TeamAppraisals api={api} />);
    expect(await screen.findByText("Probation")).toBeTruthy();
  });
});

describe("the settings", () => {
  it("sets the minimum service", async () => {
    // Z-39b added the reminder days, required in the contract.
    const SETTINGS = { ratingLabels: LABELS, selfReviewEnabled: true, selfReviewDays: 14, managerReviewDays: 14, minServiceDays: 90, reminderDays: 3, source: "D-31", version: '"100"' };
    const { api, calls } = routedApi((c) => {
      if (c.url === "/appraisal-settings" && c.method === "GET") return [200, SETTINGS, { etag: '"100"' }];
      if (c.url === "/appraisal-settings") return [200, { ...SETTINGS, minServiceDays: 60 }, { etag: '"101"' }];
      if (c.url === "/policy-settings") return [200, { data: [] }];
      return [500];
    });
    const user = userEvent.setup();
    render(<AppraisalSettingsPage api={api} />);
    const field = await screen.findByLabelText("Minimum service (days)");
    await user.clear(field);
    await user.type(field, "400");
    await user.click(screen.getByRole("button", { name: "Save settings" }));
    expect(screen.getByText("Choose 0 to 365 days.")).toBeTruthy();
    await user.clear(field);
    await user.type(field, "60");
    await user.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findByText(/Saved as a new version/)).toBeTruthy();
    expect((calls.find((c) => c.method === "PUT")?.body as { minServiceDays: number }).minServiceDays).toBe(60);
  });
});
