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
import { addDays, cycleDateErrors, daysError, daysLeftWords, departmentRows, labelsError, longTextError, stageCells, stagePill } from "./appraisals-client";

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
    // The overall rating is a radio group of chips on the cycle's scale (UX-E-410).
    const chips = within(dialog).getByRole("radiogroup", { name: "Overall rating" });
    expect(within(chips).getAllByRole("radio").map((r) => r.getAttribute("aria-label"))).toEqual(LABELS.map((l, i) => `${i + 1} · ${l}`));
    await user.click(within(chips).getByRole("radio", { name: "4 · Exceeded" }));
    expect(within(chips).getByRole("radio", { name: "4 · Exceeded" }).getAttribute("aria-checked")).toBe("true");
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

describe("the export's layout (UX-E-401 to 413)", () => {
  it("draws the stage strip with due dates and states, from one appraisal or a group's counts", () => {
    const c = cycle();
    const one = stageCells({ cycle: c, today: "2027-01-08", stage: "self_review" });
    expect(one.map((s) => [s.label, s.state, s.due, s.words])).toEqual([
      ["Self-review", "now", "2027-01-15", "7 days left"],
      ["Manager rating", "later", "2027-01-31", "Not started"],
      ["HR sign-off", "later", null, "Not started"],
      ["Complete", "later", null, "Not started"],
    ]);
    expect(stageCells({ cycle: c, today: "2027-01-08", stage: "signed_off" }).every((s) => s.state === "done" && s.words === "Done")).toBe(true);
    // A group: the earliest stage anyone is at is now, its track filled with the share past it.
    const group = stageCells({ cycle: c, today: "2027-02-02", counts: { total: 4, selfReview: 0, managerReview: 1, hrReview: 2, signedOff: 1 } });
    expect(group.map((s) => [s.state, s.progress, s.words])).toEqual([
      ["done", 100, "Done"],
      ["now", 75, "2 days overdue"],
      ["later", 0, "Not started"],
      ["later", 0, "Not started"],
    ]);
    expect(daysLeftWords("2027-01-15", "2027-01-15")).toBe("Due today");
    expect(stageCells({ cycle: cycle({ selfReviewEnabled: false, selfReviewDue: null }), today: "", stage: "manager_review" }).map((s) => s.words)).toEqual(["In progress", "Not started", "Not started"]);
  });

  it("groups a cycle's appraisals by department, leaving out the removed", () => {
    expect(
      departmentRows([
        { employee: asha, stage: "hr_review", removed: null },
        { employee: mohan, stage: "self_review", removed: null },
        { employee: ravi, stage: "manager_review", removed: null },
        { employee: { ...ravi, employeeId: "e3" }, stage: "signed_off", removed: { at: "2026-12-20T10:00:00Z", reason: "Left", by: "Hema H" } },
      ] as never),
    ).toEqual([
      // UX-E-406: whose self-review or rating waits, for the department's Remind.
      { department: "Engineering", eligible: 2, selfReviews: 1, ratings: 1, waitingSelf: [mohan.employeeId], waitingRating: [] },
      { department: "No department", eligible: 1, selfReviews: 1, ratings: 0, waitingSelf: [], waitingRating: [ravi.employeeId] },
    ]);
  });

  it("gives HR's cycle the stage strip and the Overview and Departments tabs in the header card", async () => {
    const rows = [
      { id: "a1", employee: asha, appraiser: mohan, stage: "hr_review", selfSubmittedAt: "2026-12-20T11:00:00Z", signedOffAt: null, canSignOff: true, canChangeAppraiser: false },
      { id: "a2", employee: ravi, appraiser: null, stage: "manager_review", selfSubmittedAt: null, signedOffAt: null, canSignOff: false, canChangeAppraiser: true },
    ];
    const { api: a } = api((c) => (c.url === "/hr/appraisal-cycles/c1" ? [200, { cycle: cycle({ minServiceDays: 90 }), counts, appraisals: rows }, { etag: '"1"' }] : undefined));
    const user = userEvent.setup();
    const { container } = render(<HrAppraisalCycle api={a} cycleId="c1" manage today="2027-01-20" />);
    const card = (await screen.findByRole("heading", { level: 1, name: "Appraisal 2026" })).closest(".rounded-\\[14px\\]") as HTMLElement;
    expect(within(card).getByRole("list", { name: "Appraisal stages" })).toBeTruthy();
    expect(within(card).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Overview", "Departments2"]);
    // The KPIs with their icon chips (L2754).
    const kpis = screen.getByRole("region", { name: "Cycle at a glance" });
    expect(within(within(kpis).getByText("Self-reviews").parentElement!).getByText("100%")).toBeTruthy();
    expect(within(within(kpis).getByText("Manager reviews").parentElement!).getByText("50%")).toBeTruthy();
    expect(within(within(kpis).getByText("Days to ratings due").parentElement!).getByText("11")).toBeTruthy();
    // The funnel rows (L1471-1477).
    expect(within(screen.getByRole("list", { name: "Steps" })).getAllByRole("listitem").map((li) => li.querySelector("b")?.textContent)).toEqual([
      "Self-review submitted",
      "Manager rated",
      "Signed off by HR",
    ]);
    // The header actions carry icons (UX-E-407).
    for (const name of ["All cycles", "Add someone", "Change dates", "Close cycle"]) expect(screen.getByRole(name === "All cycles" ? "link" : "button", { name }).querySelector("svg")).toBeTruthy();
    await user.click(within(card).getByRole("tab", { name: /Departments/ }));
    const depts = screen.getByRole("region", { name: "Departments table" });
    expect(within(depts).getAllByRole("rowheader").map((h) => h.textContent)).toEqual(["EEngineering0 self-reviews to go", "NDNo department0 self-reviews to go"]);
    expect(within(depts).getAllByText("On track")).toHaveLength(2);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("titles the employee's page with the cycle's year and adds the ratings over time and the eligibility", async () => {
    const earlier = appraisal({ id: "a0", cycle: cycle({ id: "c0", year: 2025, status: "closed" }), stage: "signed_off", rating });
    const { api: a } = api((c) => (c.url === "/me/appraisals" ? [200, { data: [appraisal({ canSelfReview: true, cycle: cycle({ minServiceDays: 90 }) }), earlier] }] : undefined));
    const { container } = render(<MyAppraisals api={a} timeZone="Asia/Kolkata" />);
    expect(await screen.findByRole("heading", { level: 1, name: "Appraisal · 2026" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Previous reviews" }).getAttribute("href")).toBe("#previous-reviews");
    expect(screen.getByRole("img", { name: "Final ratings: 4 · Exceeded in 2025" })).toBeTruthy();
    const facts = within(screen.getByRole("region", { name: "Eligibility" })).getAllByRole("listitem").map((li) => li.textContent);
    expect(facts).toEqual(["You are in the 2026 cycle.", "At least 90 days' service by 31 Dec 2026.", "Mohan M rates your appraisal."]);
    // Save draft before Submit, in the footer bar (L1157-1160).
    const buttons = screen.getAllByRole("button").map((b) => b.textContent);
    expect(buttons.indexOf("Save draft")).toBeLessThan(buttons.indexOf("Submit self-review"));
    expect(await axeViolations(container)).toEqual([]);
  });

  it("puts the team's reviews behind a search and a To review / All segment", async () => {
    const waiting = appraisal({ stage: "manager_review", selfReview: "Fictional: shipped leave.", selfSubmittedAt: "2026-12-20T11:00:00Z", canRate: true });
    const other = appraisal({ id: "a2", employee: ravi, stage: "self_review" });
    const { api: a } = api((c) => (c.url === "/team/appraisals" ? [200, { data: [waiting, other] }] : undefined));
    const user = userEvent.setup();
    render(<TeamAppraisals api={a} today="2027-01-20" />);
    expect(await screen.findByRole("heading", { level: 1, name: "Team appraisals" })).toBeTruthy();
    const seg = screen.getByRole("radiogroup", { name: "Show" });
    expect(within(seg).getByRole("radio", { name: /^To review\s*1$/ }).getAttribute("aria-checked")).toBe("true");
    const table = () => screen.getByRole("region", { name: "Team appraisals table" });
    expect(within(table()).queryByText("Ravi K")).toBeNull();
    expect(within(table()).getByText("Needs your rating")).toBeTruthy();
    expect(within(table()).getByText("Submitted")).toBeTruthy();
    await user.click(within(seg).getByRole("radio", { name: /^All\s*2$/ }));
    expect(within(table()).getByText("Ravi K")).toBeTruthy();
    expect(within(table()).getByText("Not submitted")).toBeTruthy();
    await user.type(screen.getByRole("searchbox", { name: "Search team" }), "ravi");
    expect(within(table()).queryByText("Asha A")).toBeNull();
  });

  it("sorts the team's reviews from the Sort menu (UX-E-408)", async () => {
    const zoya = { employeeId: "e3", employeeCode: "ATS-000003", name: "Zoya Z", department: "Design" };
    const list = [
      appraisal({ id: "a1", employee: ravi, stage: "manager_review", canRate: true }),
      appraisal({ id: "a2", employee: zoya, stage: "hr_review", rating: { ...rating, rating: 5, label: "Far exceeded" } }),
      appraisal({ id: "a3", employee: asha, stage: "signed_off", rating: { ...rating, rating: 2, label: "Partly met" } }),
      appraisal({ id: "a0", employee: asha, cycle: cycle({ id: "c0", year: 2025, status: "closed" }), stage: "signed_off", rating }),
    ];
    const { api: a } = api((c) => (c.url === "/team/appraisals" ? [200, { data: list }] : undefined));
    const user = userEvent.setup();
    const { container } = render(<TeamAppraisals api={a} today="2027-01-20" />);
    await screen.findByRole("heading", { level: 1, name: "Team appraisals" });
    await user.click(within(screen.getByRole("radiogroup", { name: "Show" })).getByRole("radio", { name: /^All\s*4$/ }));
    const names = () =>
      within(screen.getByRole("region", { name: "Team appraisals table" }))
        .getAllByRole("row")
        .slice(1)
        .map((r) => /View (.+)$/.exec(within(r).getByRole("button", { name: /^View / }).getAttribute("aria-label")!)![1] + " " + /\b20\d\d\b/.exec(r.textContent!)![0]);
    // The list as the API orders it: the newest cycle first.
    expect(names()).toEqual(["Ravi K 2026", "Zoya Z 2026", "Asha A 2026", "Asha A 2025"]);
    expect(screen.getByText("Showing 4 of 4")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    // Each choice closes the menu, so it is opened again for the next one.
    const pick = async (item: string) => {
      await user.click(screen.getByRole("button", { name: /^Sort: / }));
      await user.click(await screen.findByRole("menuitemradio", { name: item }));
    };
    expect(screen.getByRole("button", { name: "Sort: Cycle, descending" })).toBeTruthy();
    await pick("Employee");
    await pick("Ascending");
    expect(screen.getByRole("button", { name: "Sort: Employee, ascending" })).toBeTruthy();
    expect(names()).toEqual(["Asha A 2026", "Asha A 2025", "Ravi K 2026", "Zoya Z 2026"]);
    await pick("Your rating");
    // The lowest rating first; the one not rated yet stays last in either direction.
    expect(names()).toEqual(["Asha A 2026", "Asha A 2025", "Zoya Z 2026", "Ravi K 2026"]);
    await pick("Descending");
    expect(names()).toEqual(["Zoya Z 2026", "Asha A 2025", "Asha A 2026", "Ravi K 2026"]);
    await pick("Status");
    await pick("Ascending");
    // Needs your rating, Rated, then Signed off.
    expect(names()).toEqual(["Ravi K 2026", "Zoya Z 2026", "Asha A 2026", "Asha A 2025"]);
    await pick("Cycle");
    expect(names()).toEqual(["Asha A 2025", "Ravi K 2026", "Zoya Z 2026", "Asha A 2026"]);
  });

  it("pages a long team list 25 at a time (UX-E-408)", async () => {
    const list = Array.from({ length: 30 }, (_, i) =>
      appraisal({ id: `a${i}`, employee: { employeeId: `e${i}`, employeeCode: `ATS-0001${String(i).padStart(2, "0")}`, name: `Person ${String(i).padStart(2, "0")}`, department: null }, stage: "self_review" }),
    );
    const { api: a } = api((c) => (c.url === "/team/appraisals" ? [200, { data: list }] : undefined));
    const user = userEvent.setup();
    render(<TeamAppraisals api={a} today="2027-01-20" />);
    await screen.findByRole("heading", { level: 1, name: "Team appraisals" });
    const rows = () => within(screen.getByRole("region", { name: "Team appraisals table" })).getAllByRole("row").length - 1;
    expect(rows()).toBe(25);
    expect(screen.getByText("Showing 25 of 30")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Previous page" }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(rows()).toBe(5);
    expect(screen.getByText("Showing 5 of 30")).toBeTruthy();
    // A search starts again from the first page.
    await user.type(screen.getByRole("searchbox", { name: "Search team" }), "Person 0");
    expect(rows()).toBe(10);
    expect(screen.getByText("Showing 10 of 10")).toBeTruthy();
  });
});
