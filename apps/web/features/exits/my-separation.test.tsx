// My profile › Separation (IMP-126 point 11; Profile.dc.html L1636-1673, L2668-2696): the status
// card, the six steps, the terms from the company's exit settings, "Submit resignation" with the
// design's fields checked after a submit attempt plus the API's rules, and "Withdraw resignation"
// while it is submitted. Against the fake API.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import type { MyExit } from "./exits-client";
import { exitOf, item, mine, TERMS } from "./exits-test-data";
import { MySeparation } from "./my-separation";

const TODAY = "2026-12-15";
const SUBMITTED = exitOf({
  status: "submitted",
  finalLastWorkingDay: null,
  managerLastWorkingDay: null,
  shortfallDays: null,
  acceptedBy: null,
  acceptedAt: null,
  confirmedBy: null,
  confirmedAt: null,
  clearance: [],
  clearanceDone: 0,
  clearanceTotal: 0,
  context: null,
  canConfirm: false,
  canCancel: false,
});

function fake(
  first: MyExit | null,
  over: (c: Call) => Reply | undefined = () => undefined,
) {
  let current = first;
  const api = routedApi((c) => {
    const o = over(c);
    if (o) {
      if (
        o[0] < 300 &&
        o[1] &&
        typeof o[1] === "object" &&
        "status" in (o[1] as object)
      )
        current = mine(o[1] as MyExit["exit"]);
      return o;
    }
    if (c.method === "GET" && c.url === "/me/exit")
      return current ? [200, current] : [404, { status: 404 }];
    return [404, { status: 404 }];
  });
  return api;
}

const show = (api: ReturnType<typeof fake>["api"]) =>
  render(<MySeparation api={api} today={TODAY} />);

describe("MySeparation", () => {
  it("shows no separation in progress, how it works and the terms (L1639-1664)", async () => {
    const { container } = show(fake(mine(null)).api);
    expect(
      await screen.findByRole("heading", { name: "No separation in progress" }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "You're an active, confirmed employee. If you decide to resign, submit it here so your manager and HR are notified and the exit steps are tracked.",
      ),
    ).toBeTruthy();
    const steps = screen.getByRole("list", { name: "How separation works" });
    expect(
      within(steps)
        .getAllByRole("listitem")
        .map((li) => li.querySelector("[data-step]")?.textContent),
    ).toEqual([
      "Resignation submitted",
      "Manager acceptance",
      "Notice period & handover",
      "Exit clearance",
      "Exit interview",
      "Full & final settlement",
    ]);
    const terms = screen.getByRole("region", { name: "Separation terms" });
    expect(within(terms).getByText("60 days (confirmed)")).toBeTruthy();
    expect(within(terms).getByText("13 Feb 2027")).toBeTruthy();
    expect(
      within(terms).getByText(
        "Recovered from your final settlement, with your consent",
      ),
    ).toBeTruthy();
    // IMP-425: the employee reads that the terms are provisional, in plain words. The rule's code and
    // its research source are for HR, on the exit settings (exit-settings.test.tsx).
    expect(within(terms).getByText("Provisional terms, until your company confirms them. Ask HR if you have a question.")).toBeTruthy();
    expect(terms.textContent).not.toMatch(/BR-EXT-001|Source:/);
    expect(
      screen.getByRole("button", { name: "Submit resignation" }),
    ).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("submits a resignation, checking the fields only after a submit attempt (L2694-2696)", async () => {
    const { api, calls } = fake(mine(null), (c) =>
      c.method === "POST" && c.url === "/me/exit"
        ? [
            201,
            {
              ...SUBMITTED,
              requestedLastWorkingDay: "2027-02-12",
              reason: "Higher studies",
            },
          ]
        : undefined,
    );
    show(api);
    await userEvent.click(
      await screen.findByRole("button", { name: "Submit resignation" }),
    );
    const form = screen.getByRole("dialog", { name: "Submit resignation" });
    expect(
      within(form).getByText("Sent to your manager with a copy to HR"),
    ).toBeTruthy();
    expect(
      within(form).getByText(
        "Notice period is 60 days as a confirmed employee: your last working day by notice is 13 Feb 2027.",
      ),
    ).toBeTruthy();
    expect(
      within(form).queryByText("Proposed last working day is required."),
    ).toBeNull();
    const reasons = within(form).getByRole("radiogroup", { name: /^Reason/ });
    expect(
      within(reasons)
        .getAllByRole("radio")
        .map((r) => r.textContent),
    ).toEqual([
      "Career growth",
      "Higher studies",
      "Relocation",
      "Personal",
      "Other",
    ]);
    expect(
      within(reasons)
        .getByRole("radio", { name: "Career growth" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    await userEvent.click(
      within(form).getByRole("button", { name: "Submit resignation" }),
    );
    expect(
      within(form).getByText("Proposed last working day is required."),
    ).toBeTruthy();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(form).getByLabelText(/^Proposed last working day/),
      ),
    );
    await userEvent.type(
      within(form).getByLabelText(/^Proposed last working day/),
      "2027-02-12",
    );
    await userEvent.click(
      within(reasons).getByRole("radio", { name: "Higher studies" }),
    );
    await userEvent.type(
      within(form).getByLabelText("Message to your manager"),
      "Thank you for everything.",
    );
    await userEvent.click(
      within(form).getByRole("switch", {
        name: "Request notice period buyout",
      }),
    );
    await userEvent.click(
      within(form).getByRole("switch", {
        name: "Recover any notice shortfall from my final settlement",
      }),
    );
    await userEvent.click(
      within(form).getByRole("button", { name: "Submit resignation" }),
    );
    expect(
      await screen.findByRole("status", { name: "Resignation submitted" }),
    ).toBeTruthy();
    const post = calls.find(
      (c) => c.method === "POST" && c.url === "/me/exit",
    )!;
    expect(post.headers.get("Idempotency-Key")).toBeTruthy();
    expect(post.body).toEqual({
      reason: "Higher studies",
      requestedLastWorkingDay: "2027-02-12",
      note: "Thank you for everything.",
      recoveryConsent: true,
      buyoutRequested: true,
    });
    expect(
      await screen.findByRole("heading", {
        name: "Resignation submitted · awaiting manager acceptance",
      }),
    ).toBeTruthy();
  });

  it("refuses a date outside today to a year ahead, and words the API's conflict", async () => {
    const { api } = fake(mine(null), (c) =>
      c.method === "POST" && c.url === "/me/exit"
        ? [409, { status: 409, code: "not_eligible" }]
        : undefined,
    );
    show(api);
    await userEvent.click(
      await screen.findByRole("button", { name: "Submit resignation" }),
    );
    const form = screen.getByRole("dialog", { name: "Submit resignation" });
    await userEvent.type(
      within(form).getByLabelText(/^Proposed last working day/),
      "2026-12-01",
    );
    await userEvent.click(
      within(form).getByRole("button", { name: "Submit resignation" }),
    );
    expect(
      within(form).getByText("Pick a day from today to a year ahead."),
    ).toBeTruthy();
    await userEvent.clear(
      within(form).getByLabelText(/^Proposed last working day/),
    );
    await userEvent.type(
      within(form).getByLabelText(/^Proposed last working day/),
      "2027-01-15",
    );
    await userEvent.click(
      within(form).getByRole("button", { name: "Submit resignation" }),
    );
    expect(
      await within(form).findByText(
        "Only someone who has joined and is not already leaving can be separated.",
      ),
    ).toBeTruthy();
  });

  it("shows a submitted resignation's progress and withdraws it (L2670-2678)", async () => {
    const { api, calls } = fake(mine(SUBMITTED), (c) =>
      c.url === "/me/exit/withdraw"
        ? [
            200,
            {
              ...SUBMITTED,
              status: "withdrawn",
              withdrawnAt: "2026-12-15T05:00:00Z",
            },
          ]
        : undefined,
    );
    const { container } = show(api);
    expect(
      await screen.findByRole("heading", {
        name: "Resignation submitted · awaiting manager acceptance",
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Proposed last working day 15 Jan 2027. Reason: Career growth. Karthik Raman accepts it in their approvals; HR then confirms the terms.",
      ),
    ).toBeTruthy();
    const steps = screen.getByRole("list", { name: "Separation progress" });
    expect(
      within(steps)
        .getAllByRole("listitem")
        .map((li) =>
          li.querySelector("[data-state]")?.getAttribute("data-state"),
        ),
    ).toEqual(["done", "current", "todo", "todo", "todo", "todo"]);
    expect(
      screen.queryByRole("button", { name: "Submit resignation" }),
    ).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(
      screen.getByRole("button", { name: "Withdraw resignation" }),
    );
    expect(
      await screen.findByRole("status", { name: "Resignation withdrawn" }),
    ).toBeTruthy();
    expect(
      calls.some((c) => c.method === "POST" && c.url === "/me/exit/withdraw"),
    ).toBe(true);
    expect(
      await screen.findByRole("heading", { name: "No separation in progress" }),
    ).toBeTruthy();
  });

  it("shows the notice and each team's clearance once HR has confirmed, without a withdraw", async () => {
    const clearing = exitOf({
      status: "clearing",
      context: null,
      canConfirm: false,
      canCancel: false,
      clearance: [
        item("it", { state: "cleared" }),
        item("finance", { state: "flagged", note: "Salary advance open" }),
        item("manager"),
        item("hr"),
      ],
    });
    show(fake(mine(clearing)).api);
    expect(
      await screen.findByRole("heading", {
        name: "On notice · last working day 29 Jan 2027",
      }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Withdraw resignation" }),
    ).toBeNull();
    const clearance = screen.getByRole("region", { name: "Exit clearance" });
    const rows = within(clearance).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual([
      "IT · Laptop, accessories and access revokedCleared",
      "Finance · Advances, loans and expense claimsFlagged: Salary advance open",
      "Manager · Handover and project accessPending",
      "HR · No Dues certificate and exit interviewPending",
    ]);
    const terms = screen.getByRole("region", { name: "Separation terms" });
    expect(within(terms).getByText("60 days")).toBeTruthy();
    expect(within(terms).getByText("29 Jan 2027")).toBeTruthy();
  });

  it("says when the person has no employee record, and retries a failed load", async () => {
    const { unmount } = show(fake(null).api);
    expect(
      await screen.findByText(
        "Separation is for people with an employee record.",
      ),
    ).toBeTruthy();
    unmount();
    let fail = true;
    const { api } = fake(mine(null), (c) =>
      fail && c.url === "/me/exit" ? [500, { status: 500 }] : undefined,
    );
    show(api);
    expect(
      await screen.findByText(/Your separation could not be loaded/),
    ).toBeTruthy();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("heading", { name: "No separation in progress" }),
    ).toBeTruthy();
  });

  it("names the probation notice from the terms", async () => {
    show(
      fake(
        mine(null, {
          ...TERMS,
          tier: "probation",
          noticeDays: 30,
          policyLastWorkingDay: "2027-01-14",
          shortfallRecovered: false,
        }),
      ).api,
    );
    const terms = await screen.findByRole("region", {
      name: "Separation terms",
    });
    expect(within(terms).getByText("30 days (on probation)")).toBeTruthy();
    expect(within(terms).getByText("Not recovered")).toBeTruthy();
    await userEvent.click(
      screen.getByRole("button", { name: "Submit resignation" }),
    );
    const form = screen.getByRole("dialog", { name: "Submit resignation" });
    expect(
      within(form).queryByRole("switch", { name: /shortfall/ }),
    ).toBeNull();
  });
});
