// Appraisals (IMP-183 on the IMP-182 API; owner decision 2026-12-16 item 23; PERF-001): the employee's
// self-review and their rating only after the sign-off, the appraiser's rating on the cycle's scale,
// HR's cycles, sign-off and appraiser, and the settings with their lock, against the fake API.
// Fictional data only.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { AppraisalSettingsPage } from "./appraisal-settings";
import { HrAppraisalCycle, HrAppraisalCycles } from "./hr-appraisals";
import { MyAppraisals } from "./my-appraisals";
import { TeamAppraisals } from "./team-appraisals";
import { addDays, cycleDateErrors, daysError, labelsError, longTextError, stagePill } from "./appraisals-client";

const LABELS = ["Not met", "Partly met", "Met", "Exceeded", "Far exceeded"];
const cycle = (over: Record<string, unknown> = {}) => ({
  id: "c1",
  year: 2026,
  periodStart: "2026-01-01",
  periodEnd: "2026-12-31",
  selfReviewEnabled: true,
  selfReviewDue: "2027-01-15",
  managerReviewDue: "2027-01-31",
  ratingLabels: LABELS,
  status: "open",
  openedAt: "2026-12-17T09:00:00Z",
  closedAt: null,
  version: '"1"',
  ...over,
});
const asha = { employeeId: "e1", employeeCode: "ATS-000001", name: "Asha A", department: "Engineering" };
const ravi = { employeeId: "e2", employeeCode: "ATS-000002", name: "Ravi K", department: null };
const mohan = { employeeId: "e9", employeeCode: "ATS-000042", name: "Mohan M", department: "Engineering" };
const appraisal = (over: Record<string, unknown> = {}) => ({
  id: "a1",
  cycle: cycle(),
  employee: asha,
  appraiser: mohan,
  stage: "self_review",
  selfReview: null,
  selfSubmittedAt: null,
  rating: null,
  signedOffAt: null,
  signedOffBy: null,
  canSelfReview: false,
  canRate: false,
  canSignOff: false,
  canChangeAppraiser: false,
  ...over,
});
const rating = { rating: 4, label: "Exceeded", comments: "Fictional: steady delivery.", ratedAt: "2027-01-08T10:00:00Z", ratedBy: "Mohan M" };
const counts = { total: 2, selfReview: 0, managerReview: 1, hrReview: 1, signedOff: 0 };
const SETTINGS = {
  ratingLabels: LABELS,
  selfReviewEnabled: true,
  selfReviewDays: 14,
  managerReviewDays: 14,
  // Z-39a added the minimum service (D-31 (1)) and Z-39b the reminder days, required in the contract.
  minServiceDays: 90,
  reminderDays: 3,
  source: "Owner decision 2026-12-16 (item 23); provisional default (IMP-182)",
  version: '"100"',
};
const LOCK = { area: "appraisals", lock: { reason: "Calibration under review", lockedBy: "Arun Admin", lockedAt: "2026-12-17T08:00:00Z" } };

function api(route: (c: Call) => Reply | undefined, locked = false) {
  return routedApi((c) => {
    const r = route(c);
    if (r) return r;
    if (c.url === "/policy-settings") return [200, { data: locked ? [LOCK] : [] }];
    if (c.url === "/appraisal-settings" && c.method === "GET") return [200, SETTINGS, { etag: '"100"' }];
    return [500];
  });
}

describe("Appraisals rules", () => {
  it("checks the texts, dates, labels and days as the API does", () => {
    expect(longTextError("  ", "self-review")).toBe("Write your self-review.");
    expect(longTextError("x".repeat(4001), "comments")).toBe("Keep your comments to 4,000 characters.");
    expect(addDays("2026-12-17", 14)).toBe("2026-12-31");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    const ok = { periodStart: "2026-01-01", periodEnd: "2026-12-31", selfReviewDue: "2027-01-15", managerReviewDue: "2027-01-31" };
    expect(cycleDateErrors(ok, true)).toEqual({});
    expect(cycleDateErrors({ ...ok, periodEnd: "2025-12-31" }, true).periodEnd).toBe("End the period on or after its start, within two years.");
    expect(cycleDateErrors({ ...ok, managerReviewDue: "2027-01-01" }, true).managerReviewDue).toBe("Make ratings due on or after the self-reviews.");
    expect(cycleDateErrors({ ...ok, selfReviewDue: "", managerReviewDue: "2027-01-01" }, false)).toEqual({});
    expect(labelsError(["Low", "High"])).toBe("Give the scale 3 to 10 points.");
    expect(labelsError(["Low", "low", "High"])).toBe("Give each point a different label.");
    expect(labelsError(["Low", " ", "High"])).toBe("Give each point a label of 1 to 40 characters.");
    expect(labelsError(LABELS)).toBeUndefined();
    expect(daysError("0")).toBe("Choose 1 to 90 days.");
    expect(daysError("91")).toBe("Choose 1 to 90 days.");
    expect(daysError("14")).toBeUndefined();
    expect(stagePill("signed_off")).toEqual({ status: "approved", label: "Signed off" });
  });
});

describe("MyAppraisals", () => {
  it("takes the self-review once and says the appraiser is told", async () => {
    let submitted = false;
    const { api: a, calls } = api((c) => {
      if (c.url === "/me/appraisals") return [200, { data: [submitted ? appraisal({ stage: "manager_review", selfReview: "Fictional: shipped leave." }) : appraisal({ canSelfReview: true })] }];
      if (c.url === "/me/appraisals/a1/self-review") {
        submitted = true;
        return [200, appraisal({ stage: "manager_review", selfReview: "Fictional: shipped leave." })];
      }
      return undefined;
    });
    const user = userEvent.setup();
    const { container } = render(<MyAppraisals api={a} timeZone="Asia/Kolkata" />);
    expect(await screen.findByRole("heading", { name: "Appraisal 2026" })).toBeTruthy();
    expect(screen.getByRole("list", { name: "Appraisal stages" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Submit self-review" }));
    expect(screen.getByText("Write your self-review.")).toBeTruthy();
    await user.type(screen.getByLabelText("Your self-review"), "Fictional: shipped leave.");
    await user.click(screen.getByRole("button", { name: "Submit self-review" }));
    expect((await screen.findByRole("status", { name: "Self-review submitted" })).textContent).toContain("Your self-review is submitted. Your appraiser is told.");
    expect(calls.filter((c) => c.method === "POST").map((c) => c.body)).toEqual([{ selfReview: "Fictional: shipped leave." }]);
    expect(await screen.findByText("Your rating is shown once HR has signed your appraisal off.")).toBeTruthy();
  });

  it("shows the rating and the comments after the sign-off, and an empty state before any cycle", async () => {
    const { api: a } = api((c) => (c.url === "/me/appraisals" ? [200, { data: [appraisal({ stage: "signed_off", selfReview: "Mine.", rating, signedOffAt: "2027-01-12T09:30:00Z", signedOffBy: "Hema H" })] }] : undefined));
    render(<MyAppraisals api={a} timeZone="Asia/Kolkata" />);
    expect(await screen.findByText("4 · Exceeded")).toBeTruthy();
    expect(screen.getByText("Fictional: steady delivery.")).toBeTruthy();
    expect(screen.getByText(/Signed off 12 Jan 2027 by Hema H\. Appraisals have no effect on pay\./)).toBeTruthy();

    const empty = api((c) => (c.url === "/me/appraisals" ? [200, { data: [] }] : undefined));
    render(<MyAppraisals api={empty.api} timeZone="Asia/Kolkata" />);
    expect(await screen.findByText("No appraisal yet")).toBeTruthy();
  });

  it("offers a retry when loading fails", async () => {
    const { api: a } = api(() => [500]);
    render(<MyAppraisals api={a} timeZone="Asia/Kolkata" />);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
  });
});

describe("TeamAppraisals", () => {
  it("rates on the cycle's scale with comments", async () => {
    const waiting = appraisal({ stage: "manager_review", selfReview: "Fictional: shipped leave.", canRate: true });
    const { api: a, calls } = api((c) => {
      if (c.url === "/team/appraisals") return [200, { data: [waiting] }];
      if (c.url === "/team/appraisals/a1/rating") return [200, { ...waiting, stage: "hr_review", rating }];
      return undefined;
    });
    const user = userEvent.setup();
    const { container } = render(<TeamAppraisals api={a} />);
    expect(await screen.findByText("1 waiting for your rating")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Rate Asha A" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Fictional: shipped leave.")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Submit rating" }));
    expect(within(dialog).getByText("Choose a rating.")).toBeTruthy();
    await user.selectOptions(within(dialog).getByLabelText("Rating"), "4");
    await user.type(within(dialog).getByLabelText("Comments"), "Fictional: steady delivery.");
    await user.click(within(dialog).getByRole("button", { name: "Submit rating" }));
    expect((await screen.findByRole("status", { name: "Rating saved" })).textContent).toContain("Your rating of Asha A is saved. HR signs it off next.");
    expect(calls.filter((c) => c.method === "PUT").map((c) => c.body)).toEqual([{ rating: 4, comments: "Fictional: steady delivery." }]);
  });

  it("says when the self-review is still due", async () => {
    const { api: a } = api((c) => {
      if (c.url === "/team/appraisals") return [200, { data: [appraisal()] }];
      return undefined;
    });
    const user = userEvent.setup();
    render(<TeamAppraisals api={a} />);
    expect(await screen.findByText("Nothing waiting for your rating")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Rate Asha A" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "View Asha A" }));
    expect(screen.getByText("The self-review is due 15 Jan 2027.")).toBeTruthy();
  });
});

describe("HrAppraisalCycles", () => {
  it("opens a cycle prefilled from the settings", async () => {
    let opened = false;
    const { api: a, calls } = api((c) => {
      if (c.url === "/hr/appraisal-cycles" && c.method === "GET") return [200, { manageCycles: true, data: opened ? [{ cycle: cycle(), counts }] : [] }];
      if (c.url === "/hr/appraisal-cycles" && c.method === "POST") {
        opened = true;
        return [201, { cycle: cycle(), counts }];
      }
      return undefined;
    });
    const user = userEvent.setup();
    const { container } = render(<HrAppraisalCycles api={a} today="2026-12-17" />);
    expect(await screen.findByText("No appraisal cycle yet")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    const openButton = (await screen.findByRole("button", { name: "Open cycle" })) as HTMLButtonElement;
    // Enabled once the settings that prefill the form are in.
    await waitFor(() => expect(openButton.disabled).toBe(false));
    await user.click(openButton);
    const dialog = await screen.findByRole("dialog");
    expect((within(dialog).getByLabelText("Self-reviews due") as HTMLInputElement).value).toBe("2026-12-31");
    expect((within(dialog).getByLabelText("Ratings due") as HTMLInputElement).value).toBe("2027-01-14");
    await user.click(within(dialog).getByRole("button", { name: "Open cycle" }));
    expect((await screen.findByRole("status", { name: "Cycle opened" })).textContent).toContain("The cycle is open. Everyone in post has an appraisal and is told in the app.");
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.body).toEqual({ year: 2026, periodStart: "2026-01-01", periodEnd: "2026-12-31", selfReviewDue: "2026-12-31", managerReviewDue: "2027-01-14" });
    expect(post.headers.get("Idempotency-Key")).toBeTruthy();
    expect((await screen.findByRole("link", { name: /Appraisal 2026/ })).getAttribute("href")).toBe("/hr/appraisals/c1");
  });

  it("disables opening while the area is locked, and hides it from branch HR", async () => {
    const locked = api((c) => (c.url === "/hr/appraisal-cycles" ? [200, { manageCycles: true, data: [] }] : undefined), true);
    const first = render(<HrAppraisalCycles api={locked.api} today="2026-12-17" />);
    expect(await screen.findByText(/Cycles cannot be opened, changed or closed until an org admin unlocks/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Open cycle" }) as HTMLButtonElement).disabled).toBe(true);
    first.unmount();

    const branch = api((c) => (c.url === "/hr/appraisal-cycles" ? [200, { manageCycles: false, data: [{ cycle: cycle(), counts }] }] : undefined));
    render(<HrAppraisalCycles api={branch.api} today="2026-12-17" />);
    expect(await screen.findByRole("link", { name: /Appraisal 2026/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open cycle" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Settings" })).toBeNull();
  });
});

describe("HrAppraisalCycle", () => {
  const rows = [
    { id: "a1", employee: asha, appraiser: mohan, stage: "hr_review", selfSubmittedAt: "2026-12-20T11:00:00Z", signedOffAt: null, canSignOff: true, canChangeAppraiser: false },
    { id: "a2", employee: ravi, appraiser: null, stage: "manager_review", selfSubmittedAt: null, signedOffAt: null, canSignOff: false, canChangeAppraiser: true },
  ];
  const detail = { cycle: cycle(), counts, appraisals: rows };

  it("reads an appraisal, signs it off, and names an appraiser", async () => {
    const { api: a, calls } = api((c) => {
      if (c.url === "/hr/appraisal-cycles/c1") return [200, detail, { etag: '"1"' }];
      if (c.url === "/hr/appraisals/a1" && c.method === "GET") return [200, appraisal({ stage: "hr_review", selfReview: "Mine.", rating, canSignOff: true })];
      if (c.url === "/hr/appraisals/a1/sign-off") return [200, appraisal({ stage: "signed_off", rating })];
      if (c.url === "/hr/appraisals/a2" && c.method === "GET") return [200, appraisal({ id: "a2", employee: ravi, appraiser: null, stage: "manager_review", canChangeAppraiser: true })];
      if (c.url === "/hr/appraisals/a2/appraiser") return [200, { ...rows[1], appraiser: asha }];
      return undefined;
    });
    const user = userEvent.setup();
    const { container } = render(<HrAppraisalCycle api={a} cycleId="c1" manage />);
    expect(await screen.findByRole("heading", { name: /Cycle progress/ })).toBeTruthy();
    expect(screen.getByText("0 of 2 appraisals complete.")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Review and sign off Asha A" }));
    let dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("4 · Exceeded")).toBeTruthy();
    expect(within(dialog).getByText(/your reading is recorded in the audit log/)).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Sign off" }));
    expect((await screen.findByRole("status", { name: "Appraisal signed off" })).textContent).toContain("Asha A's appraisal is signed off. They can now see the rating.");

    await user.click(screen.getByRole("button", { name: "Name appraiser Ravi K" }));
    dialog = await screen.findByRole("dialog");
    await user.selectOptions(await within(dialog).findByLabelText("Appraiser"), "e1");
    await user.click(within(dialog).getByRole("button", { name: "Save appraiser" }));
    expect((await screen.findByRole("status", { name: "Appraiser changed" })).textContent).toContain("Asha A now appraises Ravi K.");
    expect(calls.filter((c) => c.method !== "GET").map((c) => [c.method, c.url, c.body])).toEqual([
      ["POST", "/hr/appraisals/a1/sign-off", undefined],
      ["PUT", "/hr/appraisals/a2/appraiser", { appraiserEmployeeId: "e1" }],
    ]);
  });

  it("finds an appraiser outside the cycle and warns when they cannot sign in (KL-167)", async () => {
    const nila = { employeeId: "e7", employeeCode: "ATS-000422", name: "Nila N", department: null };
    let changed = false;
    const { api: a, calls } = api((c) => {
      if (c.url === "/hr/appraisal-cycles/c1")
        return [200, { ...detail, appraisals: [rows[0], changed ? { ...rows[1], appraiser: nila, appraiserCannotSignIn: true } : rows[1]] }, { etag: '"1"' }];
      if (c.url === "/employees")
        return [200, { data: [{ id: "e7", employeeCode: "ATS-000422", displayName: "Nila N", firstName: "Nila", lastName: "N", preferredName: null, workEmail: null, status: "active", position: null }], nextCursor: null }];
      if (c.url === "/hr/appraisals/a2" && c.method === "GET")
        return [200, appraisal({ id: "a2", employee: ravi, appraiser: changed ? nila : null, stage: "manager_review", canChangeAppraiser: true, appraiserCannotSignIn: changed })];
      if (c.url === "/hr/appraisals/a2/appraiser") {
        changed = true;
        return [200, { ...rows[1], appraiser: nila, appraiserCannotSignIn: true }];
      }
      return undefined;
    });
    const user = userEvent.setup();
    render(<HrAppraisalCycle api={a} cycleId="c1" manage />);
    await user.click(await screen.findByRole("button", { name: "Name appraiser Ravi K" }));
    let dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Find the appraiser"), "Nila");
    await waitFor(() => expect(calls.some((c) => c.url === "/employees" && new URLSearchParams(c.search).get("q") === "Nila")).toBe(true));
    await user.selectOptions(within(dialog).getByLabelText("Appraiser"), await within(dialog).findByRole("option", { name: "Nila N · ATS-000422" }));
    await user.click(within(dialog).getByRole("button", { name: "Save appraiser" }));
    expect((await screen.findByRole("status", { name: "Appraiser changed" })).textContent).toContain("Nila N now appraises Ravi K. Nila N cannot sign in yet, so they cannot rate until they can or you name someone else.");
    expect(calls.some((c) => c.method === "PUT" && JSON.stringify(c.body) === JSON.stringify({ appraiserEmployeeId: "e7" }))).toBe(true);
    expect(await screen.findByText("Cannot sign in")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Open Ravi K" }));
    dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText(/Nila N cannot sign in yet/)).toBeTruthy();
  });

  it("closes the cycle with If-Match after saying what stays unsigned", async () => {
    const { api: a, calls } = api((c) => {
      if (c.url === "/hr/appraisal-cycles/c1") return [200, detail, { etag: '"1"' }];
      if (c.url === "/hr/appraisal-cycles/c1/close") return [200, cycle({ status: "closed", closedAt: "2027-02-01T09:00:00Z", version: '"2"' })];
      return undefined;
    });
    const user = userEvent.setup();
    render(<HrAppraisalCycle api={a} cycleId="c1" manage />);
    await user.click(await screen.findByRole("button", { name: "Close cycle" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/2 appraisals are not signed off/)).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Close cycle" }));
    // Z-39c (KL-168): rated appraisals can still be signed off after closing, so the message says so.
    expect((await screen.findByRole("status", { name: "Cycle closed" })).textContent).toContain("The 2026 cycle is closed. Rated appraisals can still be signed off.");
    expect(calls.find((c) => c.method === "POST")!.headers.get("If-Match")).toBe('"1"');
  });

  it("shows a refusal from the API", async () => {
    const { api: a } = api((c) => {
      if (c.url === "/hr/appraisal-cycles/c1") return [200, detail];
      if (c.url === "/hr/appraisals/a1" && c.method === "GET") return [200, appraisal({ stage: "hr_review", rating, canSignOff: true })];
      if (c.url === "/hr/appraisals/a1/sign-off") return [409, { status: 409, code: "own_rating" }];
      return undefined;
    });
    const user = userEvent.setup();
    render(<HrAppraisalCycle api={a} cycleId="c1" manage={false} />);
    expect(screen.queryByRole("button", { name: "Close cycle" })).toBeNull();
    await user.click(await screen.findByRole("button", { name: "Review and sign off Asha A" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(await within(dialog).findByRole("button", { name: "Sign off" }));
    expect(await within(dialog).findByText("Another HR person signs off an appraisal you rated.")).toBeTruthy();
  });
});

describe("AppraisalSettingsPage", () => {
  it("saves the scale with If-Match, and is read-only under a lock", async () => {
    const { api: a, calls } = api((c) => {
      if (c.url === "/appraisal-settings" && c.method === "PUT") return [200, { ...SETTINGS, ratingLabels: ["Below", "Meets", "Above"], source: "Company setting", version: '"101"' }, { etag: '"101"' }];
      return undefined;
    });
    const user = userEvent.setup();
    const view = render(<AppraisalSettingsPage api={a} />);
    const { container } = view;
    expect(await screen.findByText(/Source: Owner decision 2026-12-16 \(item 23\)/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    await user.clear(screen.getByLabelText("Point 2"));
    await user.type(screen.getByLabelText("Point 2"), "not met");
    await user.click(screen.getByRole("button", { name: "Save settings" }));
    expect(screen.getByText("Give each point a different label.")).toBeTruthy();
    await user.clear(screen.getByLabelText("Point 2"));
    await user.type(screen.getByLabelText("Point 2"), "Partly met");
    await user.click(screen.getByRole("button", { name: "Remove point 5" }));
    await user.click(screen.getByRole("button", { name: "Save settings" }));
    expect((await screen.findByRole("status", { name: "Settings saved" })).textContent).toContain("Saved as a new version. Cycles already open keep their scale and dates.");
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.headers.get("If-Match")).toBe('"100"');
    // Z-39a: the body now carries the minimum service too (D-31 (1)); Z-39b the reminder days.
    expect(put.body).toEqual({ ratingLabels: ["Not met", "Partly met", "Met", "Exceeded"], selfReviewEnabled: true, selfReviewDays: 14, managerReviewDays: 14, minServiceDays: 90, reminderDays: 3 });

    view.unmount();

    const locked = api(() => undefined, true);
    render(<AppraisalSettingsPage api={locked.api} />);
    expect(await screen.findByText(/read-only until an org admin unlocks them/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Save settings" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByLabelText("Point 1") as HTMLInputElement).disabled).toBe(true);
  });
});
