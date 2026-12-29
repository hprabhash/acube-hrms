// Z-39c (KL-166, KL-168): the employee saves a draft of their self-review and finds it again; HR
// learns on closing that rated appraisals can still be signed off. Against the fake API. Fictional
// data only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { HrAppraisalCycle } from "./hr-appraisals";
import { MyAppraisals } from "./my-appraisals";

const LABELS = ["Not met", "Partly met", "Met", "Exceeded", "Far exceeded"];
const cycle = (over: Record<string, unknown> = {}) => ({
  id: "c1", year: 2026, periodStart: "2026-01-01", periodEnd: "2026-12-31", selfReviewEnabled: true, selfReviewDue: "2027-01-15",
  managerReviewDue: "2027-01-31", ratingLabels: LABELS, minServiceDays: 90, status: "open", openedAt: "2026-12-17T09:00:00Z", closedAt: null, version: '"1"', ...over,
});
const asha = { employeeId: "e1", employeeCode: "ATS-000001", name: "Asha A", department: "Engineering" };
const mohan = { employeeId: "e9", employeeCode: "ATS-000042", name: "Mohan M", department: "Engineering" };
const mine = (over: Record<string, unknown> = {}) => ({
  id: "a1", cycle: cycle(), employee: asha, appraiser: mohan, stage: "self_review", selfReview: null, selfSubmittedAt: null, rating: null,
  signedOffAt: null, signedOffBy: null, onProbation: false, canSelfReview: true, canRate: false, canSignOff: false, canChangeAppraiser: false,
  appraiserCannotSignIn: false, ...over,
});

describe("the employee's draft", () => {
  it("starts from the saved draft and saves another", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/me/appraisals") return [200, { data: [mine({ selfReviewDraft: { selfReview: "Fictional: first thoughts", savedAt: "2026-12-22T04:30:00Z" } })] }];
      if (c.url === "/me/appraisals/a1/self-review-draft") return [200, { selfReview: "Fictional: first thoughts, and more", savedAt: "2026-12-22T05:00:00Z" }];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<MyAppraisals api={api} timeZone="Asia/Kolkata" />);
    const box = (await screen.findByLabelText("Your self-review")) as HTMLTextAreaElement;
    expect(box.value).toBe("Fictional: first thoughts");
    expect(screen.getByText(/Draft saved 22 Dec 2026, 10:00/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    await user.type(box, ", and more");
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    expect(await screen.findByText(/Draft saved 22 Dec 2026, 10:30/)).toBeTruthy();
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ selfReview: "Fictional: first thoughts, and more" });
  });

  it("does not save a blank draft", async () => {
    const { api, calls } = routedApi((c) => (c.url === "/me/appraisals" ? [200, { data: [mine()] }] : [500]));
    const user = userEvent.setup();
    render(<MyAppraisals api={api} timeZone="Asia/Kolkata" />);
    await user.click(await screen.findByRole("button", { name: "Save draft" }));
    expect(await screen.findByText("Write your self-review.")).toBeTruthy();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("says a closed cycle's rated appraisal may still be signed off", async () => {
    const { api } = routedApi((c) =>
      c.url === "/me/appraisals" ? [200, { data: [mine({ cycle: cycle({ status: "closed" }), stage: "hr_review", canSelfReview: false })] }] : [500],
    );
    render(<MyAppraisals api={api} timeZone="Asia/Kolkata" />);
    expect(await screen.findByText("Your rating is shown once HR has signed your appraisal off.")).toBeTruthy();
  });
});

describe("closing", () => {
  it("tells HR that rated appraisals can still be signed off", async () => {
    const detail = { cycle: cycle(), counts: { total: 4, selfReview: 1, managerReview: 1, hrReview: 2, signedOff: 0 }, appraisals: [],
      reminded: { selfReview: null, rating: null, autoSelfReview: null, autoRating: null } };
    const { api } = routedApi((c) => {
      if (c.url === "/hr/appraisal-cycles/c1") return [200, detail, { etag: '"1"' }];
      if (c.url === "/hr/appraisal-cycles/c1/close") return [200, cycle({ status: "closed", version: '"2"' })];
      if (c.url === "/policy-settings") return [200, { data: [] }];
      return [500];
    });
    const user = userEvent.setup();
    render(<HrAppraisalCycle api={api} cycleId="c1" manage />);
    await user.click(await screen.findByRole("button", { name: "Close cycle" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/2 rated: you can still sign them off after closing/)).toBeTruthy();
    expect(within(dialog).getByText(/2 not yet rated stay as they are/)).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Close cycle" }));
    expect((await screen.findByRole("status", { name: "Cycle closed" })).textContent).toContain("The 2026 cycle is closed. Rated appraisals can still be signed off.");
  });
});
