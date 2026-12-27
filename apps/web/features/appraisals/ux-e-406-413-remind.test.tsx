// UX-E-406 (Appraisals.dc.html script L2768, the Departments tab's "Remind") and UX-E-413 (L2737,
// the appraiser's "Remind pending"); owner decision D-80 (7): a department's waiting people, or the
// people I appraise whose self-review waits, are told in the app and by email, once a day each.
// Fictional data.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { HrAppraisalCycle } from "./hr-appraisals";
import { TeamAppraisals } from "./team-appraisals";

const LABELS = ["Not met", "Partly met", "Met", "Exceeded", "Far exceeded"];
const cycle = {
  id: "c1", year: 2026, periodStart: "2026-01-01", periodEnd: "2026-12-31", selfReviewEnabled: true, selfReviewDue: "2027-01-15",
  managerReviewDue: "2027-01-31", ratingLabels: LABELS, status: "open", openedAt: "2026-12-17T09:00:00Z", closedAt: null, version: '"1"', minServiceDays: 0,
};
const person = (id: string, name: string, department: string) => ({ employeeId: id, employeeCode: `ATS-00000${id.slice(-1)}`, name, department });
const mohan = person("e9", "Mohan M", "Engineering");
const row = (id: string, who: ReturnType<typeof person>, stage: string) => ({
  id, cycle, employee: who, appraiser: mohan, stage, selfReview: stage === "self_review" ? null : "Fictional.", selfScore: null, selfReviewDraft: null,
  selfSubmittedAt: stage === "self_review" ? null : "2026-12-20T05:00:00Z", rating: null, signedOffAt: null, signedOffBy: null, onProbation: false,
  canSelfReview: false, canRate: stage === "manager_review", canSignOff: false, canChangeAppraiser: false, appraiserCannotSignIn: false, removed: null,
});
const rows = [
  row("a1", person("e1", "Asha A", "Engineering"), "self_review"),
  row("a2", person("e2", "Ravi K", "Engineering"), "self_review"),
  row("a3", person("e3", "Meera S", "Sales"), "manager_review"),
];
const detail = {
  cycle,
  counts: { total: 3, selfReview: 2, managerReview: 1, hrReview: 0, signedOff: 0 },
  appraisals: rows,
  reminded: { selfReview: null, rating: null, autoSelfReview: null, autoRating: null },
};

describe("a department's Remind (UX-E-406)", () => {
  it("reminds the department's waiting people only", async () => {
    const { api, calls } = routedApi((c) =>
      c.url === "/hr/appraisal-cycles/c1"
        ? [200, detail, { etag: '"1"' }]
        : c.url === "/hr/appraisal-cycles/c1/remind"
          ? [200, { kind: (c.body as { kind: string }).kind, reminded: 2, alreadyToday: 0 }]
          : c.url === "/policy-settings"
            ? [200, { data: [] }]
            : [500],
    );
    const user = userEvent.setup();
    render(<HrAppraisalCycle api={api} cycleId="c1" manage />);
    await user.click(await screen.findByRole("tab", { name: /Departments/ }));
    const table = within(screen.getByRole("region", { name: "Departments table" }));
    await user.click(table.getByRole("button", { name: "Remind Engineering" }));
    expect((await screen.findByRole("status", { name: "Reminder sent" })).textContent).toContain("Engineering · 2 people");
    const posts = () => calls.filter((c) => c.method === "POST" && c.url === "/hr/appraisal-cycles/c1/remind");
    expect(posts().at(-1)?.body).toEqual({ kind: "self_review", employeeIds: ["e1", "e2"] });
    // Sales waits for its appraiser's rating: the appraiser is reminded.
    await user.click(await within(await screen.findByRole("region", { name: "Departments table" })).findByRole("button", { name: "Remind Sales" }));
    await screen.findByText(/Sales · 2 appraisers/);
    expect(posts().at(-1)?.body).toEqual({ kind: "rating", employeeIds: ["e3"] });
  });

  it("says when they were reminded today already", async () => {
    const { api } = routedApi((c) =>
      c.url === "/hr/appraisal-cycles/c1"
        ? [200, detail, { etag: '"1"' }]
        : c.url === "/hr/appraisal-cycles/c1/remind"
          ? [409, { type: "about:blank", title: "Conflict", status: 409, code: "already_reminded", detail: "These people were reminded today already" }]
          : c.url === "/policy-settings"
            ? [200, { data: [] }]
            : [500],
    );
    const user = userEvent.setup();
    render(<HrAppraisalCycle api={api} cycleId="c1" manage />);
    await user.click(await screen.findByRole("tab", { name: /Departments/ }));
    await user.click(screen.getByRole("button", { name: "Remind Engineering" }));
    expect(await screen.findByRole("alert", { name: "Couldn't send the reminder" })).toBeTruthy();
  });
});

describe("the appraiser's Remind pending (UX-E-413)", () => {
  it("reminds the people whose self-review waits", async () => {
    const { api, calls } = routedApi((c) =>
      c.url === "/team/appraisals"
        ? [200, { data: rows }]
        : c.url === "/team/appraisals/reminders"
          ? [200, { reminded: 1, alreadyToday: 1, notPending: 0 }]
          : c.url === "/policy-settings"
            ? [200, { data: [] }]
            : [500],
    );
    const user = userEvent.setup();
    render(<TeamAppraisals api={api} />);
    await user.click(await screen.findByRole("button", { name: "Remind pending (2)" }));
    const toast = await screen.findByRole("status", { name: "Reminders sent" });
    expect(toast.textContent).toContain("1 person was reminded in the app and by email. 1 had been reminded today already.");
    expect(calls.at(-1)).toMatchObject({ url: "/team/appraisals/reminders", method: "POST", body: { employeeIds: ["e1", "e2"] } });
  });

  it("is not drawn when nobody's self-review waits", async () => {
    const { api } = routedApi((c) => (c.url === "/team/appraisals" ? [200, { data: [rows[2]] }] : c.url === "/policy-settings" ? [200, { data: [] }] : [500]));
    render(<TeamAppraisals api={api} />);
    await screen.findByRole("table");
    expect(screen.queryByRole("button", { name: /Remind pending/ })).toBeNull();
  });
});
