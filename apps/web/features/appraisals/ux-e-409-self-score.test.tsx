// UX-E-409 (Appraisals.dc.html script L2744 team columns, "Self score"; owner decision D-80 (14)):
// the employee may give themselves a score on the cycle's scale with the self-review, sent with
// it; the appraiser sees it in the team table and beside the review when rating. It never changes
// the rating. Fictional data.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { MyAppraisals } from "./my-appraisals";
import { TeamAppraisals } from "./team-appraisals";

const LABELS = ["Not met", "Partly met", "Met", "Exceeded", "Far exceeded"];
const cycle = {
  id: "c1", year: 2026, periodStart: "2026-01-01", periodEnd: "2026-12-31", selfReviewEnabled: true, selfReviewDue: "2027-01-15",
  managerReviewDue: "2027-01-31", ratingLabels: LABELS, status: "open", openedAt: "2026-12-17T09:00:00Z", closedAt: null, version: '"1"', minServiceDays: 0,
};
const asha = { employeeId: "e1", employeeCode: "ATS-000001", name: "Asha A", department: "Engineering" };
const mohan = { employeeId: "e9", employeeCode: "ATS-000042", name: "Mohan M", department: "Engineering" };
const appraisal = (over: Record<string, unknown> = {}) => ({
  id: "a1", cycle, employee: asha, appraiser: mohan, stage: "self_review", selfReview: null, selfScore: null, selfReviewDraft: null,
  selfSubmittedAt: null, rating: null, signedOffAt: null, signedOffBy: null, onProbation: false, canSelfReview: false, canRate: false,
  canSignOff: false, canChangeAppraiser: false, appraiserCannotSignIn: false, ...over,
});
const fallback = (c: { url: string }) =>
  c.url === "/policy-settings" ? ([200, { data: [] }] as [number, unknown]) : ([500] as [number]);

describe("the self score (UX-E-409)", () => {
  it("is given with the self-review, on the cycle's scale", async () => {
    const user = userEvent.setup();
    let submitted = false;
    const { api, calls } = routedApi((c) => {
      if (c.url === "/me/appraisals") return [200, { data: [submitted ? appraisal({ stage: "manager_review", selfReview: "Fictional: shipped leave.", selfScore: 4, selfSubmittedAt: "2026-12-27T05:00:00Z" }) : appraisal({ canSelfReview: true })] }];
      if (c.url === "/me/appraisals/a1/self-review") {
        submitted = true;
        return [200, appraisal({ stage: "manager_review", selfReview: "Fictional: shipped leave.", selfScore: 4, selfSubmittedAt: "2026-12-27T05:00:00Z" })];
      }
      return fallback(c);
    });
    const { container } = render(<MyAppraisals api={api} timeZone="Asia/Kolkata" />);
    const score = await screen.findByRole("radiogroup", { name: "Your score (optional)" });
    expect(within(score).getAllByRole("radio")).toHaveLength(5);
    expect(screen.getByText("No score")).toBeTruthy();
    expect(screen.getByText(/Your appraiser sees it beside your self-review. It does not change your rating./)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    await user.click(within(score).getByRole("radio", { name: "4 · Exceeded" }));
    expect(within(score).getByRole("radio", { name: "4 · Exceeded" }).getAttribute("aria-checked")).toBe("true");
    await user.type(screen.getByLabelText(/Your self-review/), "Fictional: shipped leave.");
    await user.click(screen.getByRole("button", { name: "Submit self-review" }));
    await screen.findByText("Self score: 4 · Exceeded");
    expect(calls.find((c) => c.url === "/me/appraisals/a1/self-review")?.body).toEqual({ selfReview: "Fictional: shipped leave.", selfScore: 4 });
  });

  it("is left out when none is chosen", async () => {
    const user = userEvent.setup();
    let submitted = false;
    const after = appraisal({ stage: "manager_review", selfReview: "Fictional.", selfSubmittedAt: "2026-12-27T05:00:00Z" });
    const { api, calls } = routedApi((c) => {
      if (c.url === "/me/appraisals") return [200, { data: [submitted ? after : appraisal({ canSelfReview: true })] }];
      if (c.url === "/me/appraisals/a1/self-review") {
        submitted = true;
        return [200, after];
      }
      return fallback(c);
    });
    render(<MyAppraisals api={api} timeZone="Asia/Kolkata" />);
    await user.type(await screen.findByLabelText(/Your self-review/), "Fictional.");
    await user.click(screen.getByRole("button", { name: "Submit self-review" }));
    await screen.findByText("Fictional.");
    expect(screen.queryByText(/^Self score:/)).toBeNull();
    expect(calls.find((c) => c.url === "/me/appraisals/a1/self-review")?.body).toEqual({ selfReview: "Fictional." });
  });

  it("shows the appraiser the score in the table and beside the review", async () => {
    const user = userEvent.setup();
    const waiting = appraisal({ stage: "manager_review", selfReview: "Fictional: shipped leave.", selfScore: 4, selfSubmittedAt: "2026-12-20T05:00:00Z", canRate: true });
    const { api } = routedApi((c) => (c.url === "/team/appraisals" ? [200, { data: [waiting, appraisal({ id: "a2", employee: { ...asha, employeeId: "e2", name: "Ravi K" } })] }] : fallback(c)));
    render(<TeamAppraisals api={api} />);
    const table = await screen.findByRole("table");
    expect(within(table).getByRole("columnheader", { name: "Self score" })).toBeTruthy();
    const rows = within(table).getAllByRole("row");
    const asha1 = rows.find((r) => r.textContent?.includes("Asha A"))!;
    expect(within(asha1).getByText("4 · Exceeded")).toBeTruthy();
    await user.click(within(asha1).getByRole("button", { name: "Rate Asha A" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Their score: 4 · Exceeded")).toBeTruthy();
  });
});
