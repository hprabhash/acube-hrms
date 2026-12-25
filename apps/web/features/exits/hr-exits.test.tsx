// Exits & settlement (HR-010; IMP-126 point 10; Exits.dc.html L1114-1649, L2339-2367): the header
// and the API's KPIs, the Exits table and its card view with search, filters and the status
// segment, the record sheet with Clearance, Exit interview and Details, and each action the API
// allows: confirm, cancel with a reason, clearance per team (cleared, or flagged with a note), the
// interview, and HR starting a separation. Against the fake API.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import type { Exit } from "./exits-client";
import {
  exitOf,
  item,
  KPIS,
  LONG_NAME,
  overview,
  ROWS,
} from "./exits-test-data";
import { HrExits } from "./hr-exits";
import { STATUSES, TYPES } from "./exits-logic";
import { settlementOf } from "@/features/payroll/settlement-test-data";

const TZ = "Asia/Kolkata";
const EMP = (id: string, displayName: string, status: string) => ({
  id,
  employeeCode: `ATS-${id}`,
  displayName,
  firstName: displayName,
  lastName: "",
  preferredName: null,
  status,
  workEmail: null,
  position: null,
});
const PEOPLE = [
  EMP("e-arjun", "Arjun Mehta", "active"),
  EMP("e-nila", "Nila Probation", "probation"),
  EMP("e-leaving", "Already Leaving", "on_notice"),
  EMP("e-joiner", "Future Joiner", "onboarding"),
];

const DETAIL: Record<string, Exit> = {
  x1: exitOf(),
  x2: exitOf({
    ...ROWS[1]!,
    clearance: [],
    context: null,
    acceptedBy: null,
    acceptedAt: null,
    confirmedBy: null,
    confirmedAt: null,
    managerLastWorkingDay: null,
    shortfallDays: null,
    canConfirm: true,
    canCancel: false,
    version: '"1"',
  }),
  x3: exitOf({
    ...ROWS[2]!,
    clearance: [
      item("it"),
      item("finance"),
      item("manager"),
      item("hr", { canChange: true }),
    ],
    approvalRequestId: null,
    version: '"2"',
  }),
  x4: exitOf({
    ...ROWS[3]!,
    canConfirm: false,
    canCancel: false,
    interview: {
      interviewOn: "2026-10-20",
      notes: "Moving to a larger firm; would return.",
      rehire: "yes",
      updatedBy: "Priya Venkatesh",
      updatedAt: "2026-10-20T09:00:00Z",
    },
  }),
  x5: exitOf({ ...ROWS[4]!, clearance: [], canConfirm: true }),
};

function fake(over: (c: Call) => Reply | undefined = () => undefined) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.method === "GET") {
      if (c.url === "/hr/exits") return [200, overview()];
      if (c.url === "/employees")
        return [200, { data: PEOPLE, page: { limit: 100, nextCursor: null } }];
      const one = /^\/hr\/exits\/(x\d)$/.exec(c.url);
      if (one)
        return [200, DETAIL[one[1]!], { etag: DETAIL[one[1]!]!.version }];
    }
    return [404, { status: 404 }];
  });
}

const show = (api: ReturnType<typeof fake>["api"], manages = true) =>
  render(<HrExits api={api} manages={manages} timeZone={TZ} />);
const table = () => screen.getByRole("table", { name: "Exits" });
async function open(name: string) {
  await userEvent.click(
    await screen.findByRole("button", { name: `Open ${name}` }),
  );
  return screen.findByRole("dialog", { name });
}

beforeEach(() => localStorage.clear());

describe("HrExits", () => {
  it("draws the header, the API's KPIs and the Exits table (L1119-1128, L2348-2357)", async () => {
    const { container } = show(fake().api);
    expect(
      screen.getByRole("heading", { level: 1, name: "Exits & settlement" }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Resignations through clearance, full & final settlement and relieving letters.",
      ),
    ).toBeTruthy();
    const kpis = await screen.findByRole("region", {
      name: "Exits at a glance",
    });
    const rows: [string, string, string][] = [
      [
        "In progress",
        String(KPIS.inProgress),
        "Resignations and contract ends",
      ],
      ["Leaving this month", String(KPIS.leavingThisMonth), "By 31 Dec"],
      [
        "Settling",
        String(KPIS.settling),
        "Settlement being prepared or approved",
      ],
      [
        "Exited (12 months)",
        String(KPIS.exitedLast12Months),
        "Last working day in the past 12 months",
      ],
    ];
    for (const [label, value, sub] of rows) {
      const cell = within(kpis).getByText(label).closest("div")!;
      expect(within(cell).getByText(value), label).toBeTruthy();
      expect(within(cell).getByText(sub), label).toBeTruthy();
    }
    expect(
      within(table())
        .getAllByRole("columnheader")
        .map((h) => h.textContent),
    ).toEqual([
      "Employee",
      "Type",
      "Last working day",
      "Notice",
      "Clearance",
      "Status",
      "Actions",
    ]);
    const body = within(table()).getAllByRole("row").slice(1);
    expect(body).toHaveLength(4); // In progress by default; Lalitha's settled exit is under Completed.
    const kavya = body[0]!;
    expect(within(kavya).getByText("QA Engineer · Coimbatore")).toBeTruthy();
    expect(within(kavya).getByText("29 Jan 2027")).toBeTruthy();
    expect(within(kavya).getByText("Resigned 1 Dec 2026")).toBeTruthy();
    expect(within(kavya).getByText("Serving · 45 days left")).toBeTruthy();
    expect(within(kavya).getByText("1 of 4 teams")).toBeTruthy();
    expect(within(kavya).getByText("Clearing")).toBeTruthy();
    const rohan = body[1]!;
    expect(within(rohan).getByText("8 Feb 2027")).toBeTruthy();
    expect(within(rohan).getByText("Requested")).toBeTruthy();
    expect(within(rohan).getByText("Not confirmed yet")).toBeTruthy();
    expect(within(rohan).getByText("Not started")).toBeTruthy();
    // An employer-initiated exit's sub-line says when it was recorded, not resigned.
    expect(within(body[2]!).getByText("Recorded 1 Dec 2026")).toBeTruthy();
    expect(within(body[3]!).getByText(LONG_NAME)).toBeTruthy();
    expect(within(body[3]!).getByText("No branch or designation")).toBeTruthy();
    expect(screen.getByText("Showing 4 of 5")).toBeTruthy();
    const seg = screen.getByRole("radiogroup", { name: "Status" });
    expect(
      within(seg)
        .getAllByRole("radio")
        .map((r) => r.textContent),
    ).toEqual(["In progress4", "Completed1", "All5"]);
    await userEvent.click(
      within(seg).getByRole("radio", { name: /^Completed/ }),
    );
    expect(within(table()).getAllByRole("row")).toHaveLength(2);
    expect(within(table()).getByText("Served")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("searches, filters with chips, and says when nothing matches (L1132-1170)", async () => {
    show(fake().api);
    await screen.findByRole("table", { name: "Exits" });
    await userEvent.type(
      screen.getByRole("searchbox", { name: "Search people" }),
      "rohan",
    );
    expect(within(table()).getAllByRole("row")).toHaveLength(2);
    await userEvent.clear(
      screen.getByRole("searchbox", { name: "Search people" }),
    );
    // The filter is the design's menu (`.popin` L1182-1201): fields with icons and value counts,
    // then the field's values with their counts (UX-E-312).
    await userEvent.click(screen.getByRole("button", { name: "Filter" }));
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByText("Filter by")).toBeTruthy();
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((m) => m.textContent),
    ).toEqual([`Type${TYPES.length}`, `Status${STATUSES.length}`]);
    await userEvent.click(within(menu).getByRole("menuitem", { name: /^Type/ }));
    const values = await screen.findByRole("menu");
    expect(within(values).getByRole("menuitem", { name: "Back to fields" })).toBeTruthy();
    // The values are ticked, several at a time (the design's check marks); the menu stays open.
    await userEvent.click(
      within(values).getByRole("menuitemcheckbox", { name: /^End of contract\s*\d+$/ }),
    );
    await userEvent.click(
      within(screen.getByRole("menu")).getByRole("menuitemcheckbox", { name: /^Resignation\s*\d+$/ }),
    );
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByRole("button", { name: "Filter, 1 active" })).toBeTruthy();
    expect(within(table()).getAllByRole("row")).toHaveLength(4);
    expect(screen.getByRole("group", { name: "Filter: Type is Resignation, End of contract" })).toBeTruthy();
    // Unticking one leaves the other.
    await userEvent.click(screen.getByRole("button", { name: "Filter, 1 active" }));
    await userEvent.click(within(await screen.findByRole("menu")).getByRole("menuitem", { name: /^Type/ }));
    await userEvent.click(
      within(await screen.findByRole("menu")).getByRole("menuitemcheckbox", { name: /^Resignation\s*\d+$/ }),
    );
    await userEvent.keyboard("{Escape}");
    expect(within(table()).getAllByRole("row")).toHaveLength(2);
    const chip = screen.getByRole("group", {
      name: "Filter: Type is End of contract",
    });
    await userEvent.click(
      within(chip).getByRole("button", {
        name: "Operator is. Switch to is not",
      }),
    );
    expect(within(table()).getAllByRole("row")).toHaveLength(4);
    await userEvent.type(
      screen.getByRole("searchbox", { name: "Search people" }),
      "nobody here",
    );
    expect(screen.getByText("Nothing matches")).toBeTruthy();
    expect(screen.getByText("Try a different filter or search.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(screen.queryByRole("group", { name: /^Filter:/ })).toBeNull();
  });

  it("switches to the card view and remembers it (L1150-1155, L1311-1373)", async () => {
    const { container, unmount } = show(fake().api);
    await screen.findByRole("table", { name: "Exits" });
    const view = screen.getByRole("group", { name: "View" });
    expect(
      within(view)
        .getByRole("button", { name: "Table view" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    await userEvent.click(
      within(view).getByRole("button", { name: "Card view" }),
    );
    const cards = screen.getByRole("list", { name: "Exits" });
    expect(within(cards).getAllByRole("listitem")).toHaveLength(4);
    const kavya = within(cards).getAllByRole("listitem")[0]!;
    expect(within(kavya).getByText("Type")).toBeTruthy();
    expect(within(kavya).getByText("1 of 4 teams")).toBeTruthy();
    expect(
      within(kavya).getByRole("button", { name: "Open Kavya Iyer" }),
    ).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
    unmount();
    show(fake().api);
    expect(await screen.findByRole("list", { name: "Exits" })).toBeTruthy();
  });

  it("opens the record sheet on Clearance with each team's state, and moves with Alt+arrows (L1494-1649, L2365)", async () => {
    show(fake().api);
    const sheet = await open("Kavya Iyer");
    expect(within(sheet).getByText("Clearing")).toBeTruthy();
    expect(
      within(sheet).getByText("QA Engineer · Coimbatore • Resignation"),
    ).toBeTruthy();
    expect(within(sheet).getByText("LWD 29 Jan 2027")).toBeTruthy();
    expect(
      within(sheet)
        .getAllByRole("tab")
        .map((t) => t.textContent),
    ).toEqual(["Clearance", "Exit interview", "Full & final", "Details"]);
    const teams = await within(sheet).findByRole("list", { name: "Clearance" });
    const [it_, fin, mgr, hr] = within(teams).getAllByRole("listitem");
    expect(within(it_!).getByText("IT")).toBeTruthy();
    expect(
      within(it_!).getByText("Laptop, accessories and access revoked"),
    ).toBeTruthy();
    expect(within(it_!).getByText("Cleared")).toBeTruthy();
    expect(within(it_!).getByText(/Ravi IT/)).toBeTruthy();
    expect(within(fin!).getByText("Flagged")).toBeTruthy();
    expect(
      within(fin!).getByText("Salary advance of 30000 still open"),
    ).toBeTruthy();
    expect(within(mgr!).getByText("Pending")).toBeTruthy();
    expect(within(mgr!).queryByRole("button")).toBeNull();
    expect(
      within(hr!).getByRole("button", { name: "Mark HR cleared" }),
    ).toBeTruthy();
    expect(within(hr!).getByRole("button", { name: "Flag HR" })).toBeTruthy();
    expect(
      within(sheet).getByText(
        "Still with them: 1 device, 1 loan or advance, 0 claims",
      ),
    ).toBeTruthy();
    // The steps sit in one bordered container (L1540-1550, UX-E-317).
    expect(teams.className).toContain("border");
    // Previous and Next are cards naming the neighbours (`.shnav` L1643-1646, UX-E-316).
    const nav = within(sheet).getByRole("navigation", { name: "Browse records" });
    expect(within(nav).getByRole("button", { name: "Next: Rohan Das" })).toBeTruthy();
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    const rohan = await screen.findByRole("dialog", { name: "Rohan Das" });
    expect(
      within(rohan).getByRole("button", { name: "Previous: Kavya Iyer" }),
    ).toBeTruthy();
  });

  it("shows no action of the exit it moved away from while the next one loads (review finding)", async () => {
    // The sheet stays mounted on Next, and a load keeps its last answer until the new one arrives:
    // Kavya's clearance buttons must not stay up over Rohan's id.
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    const base = fake();
    const { api, calls } = routedApi(async (c) => {
      if (c.method === "GET" && c.url === "/hr/exits/x2") await held;
      const r = await base.api.GET(c.url as never, {} as never);
      return [r.response.status, r.data ?? r.error, { etag: r.response.headers.get("etag") ?? "" }] as Reply;
    });
    show(api);
    const sheet = await open("Kavya Iyer");
    await within(sheet).findByRole("button", { name: "Mark HR cleared" });
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    await waitFor(() => expect(calls.some((c) => c.url === "/hr/exits/x2")).toBe(true));
    expect(screen.queryByRole("button", { name: "Mark HR cleared" })).toBeNull();
    expect(screen.getByRole("status", { name: "Loading the exit" })).toBeTruthy();
    release();
    expect(await screen.findByRole("dialog", { name: "Rohan Das" })).toBeTruthy();
  });

  it("keeps the exit now open when an action on the one just left answers late", async () => {
    // "Mark HR cleared" is still running when Next is pressed. Its answer is said and the list is
    // read again, but the sheet neither reads Kavya's exit again nor waits on it.
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    const base = fake();
    const { api, calls } = routedApi(async (c) => {
      if (c.url === "/hr/exits/x1/clearance/hr") {
        await held;
        return [200, exitOf({ clearance: [...DETAIL.x1!.clearance.slice(0, 3), item("hr", { state: "cleared", updatedBy: "Priya Venkatesh", canChange: true })] })];
      }
      const r = await base.api.GET(c.url as never, {} as never);
      return [r.response.status, r.data ?? r.error, { etag: r.response.headers.get("etag") ?? "" }] as Reply;
    });
    show(api);
    const sheet = await open("Kavya Iyer");
    await userEvent.click(await within(sheet).findByRole("button", { name: "Mark HR cleared" }));
    await userEvent.click(within(sheet).getByRole("button", { name: "Next: Rohan Das" }));
    const rohan = await screen.findByRole("dialog", { name: "Rohan Das" });
    const previous = within(rohan).getByRole("button", { name: "Previous: Kavya Iyer" });
    previous.focus();
    const listReads = () => calls.filter((c) => c.url === "/hr/exits").length;
    const before = listReads();
    release();
    expect(await screen.findByRole("status", { name: "HR cleared" })).toBeTruthy();
    await waitFor(() => expect(listReads()).toBe(before + 1));
    expect(calls.filter((c) => c.method === "GET" && c.url === "/hr/exits/x1")).toHaveLength(1);
    expect(screen.getByRole("dialog", { name: "Rohan Das" })).toBeTruthy();
    expect(screen.queryByRole("status", { name: "Loading the exit" })).toBeNull();
    expect(document.activeElement).toBe(previous);
  });

  it("clears the caller's team's item, and flags it only with a note", async () => {
    let flagged = false;
    const { api, calls } = fake((c) => {
      if (c.url === "/hr/exits/x1/clearance/hr") {
        const body = c.body as { state: string; note: string | null };
        flagged = body.state === "flagged";
        return [
          200,
          exitOf({
            clearance: [
              ...DETAIL.x1!.clearance.slice(0, 3),
              item("hr", {
                state: body.state as "cleared",
                note: body.note,
                updatedBy: "Priya Venkatesh",
                canChange: true,
              }),
            ],
          }),
        ];
      }
      return undefined;
    });
    show(api);
    const sheet = await open("Kavya Iyer");
    await userEvent.click(
      await within(sheet).findByRole("button", { name: "Mark HR cleared" }),
    );
    expect(
      await screen.findByRole("status", { name: "HR cleared" }),
    ).toBeTruthy();
    expect(
      calls.find((c) => c.url === "/hr/exits/x1/clearance/hr")?.body,
    ).toEqual({ state: "cleared", note: null });

    await userEvent.click(
      within(sheet).getByRole("button", { name: "Flag HR" }),
    );
    const dialog = screen.getByRole("dialog", { name: "Flag HR clearance" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Flag" }));
    expect(within(dialog).getByText("Say what is still open.")).toBeTruthy();
    await userEvent.type(
      within(dialog).getByRole("textbox", { name: /^What is still open/ }),
      "No Dues certificate not signed",
    );
    await userEvent.click(within(dialog).getByRole("button", { name: "Flag" }));
    expect(
      await screen.findByRole("status", { name: "HR flagged" }),
    ).toBeTruthy();
    expect(flagged).toBe(true);
    expect(
      calls.filter((c) => c.url === "/hr/exits/x1/clearance/hr").at(-1)?.body,
    ).toEqual({ state: "flagged", note: "No Dues certificate not signed" });
  });

  it("confirms the terms of an accepted resignation with the version as If-Match", async () => {
    const { api, calls } = fake((c) =>
      c.url === "/hr/exits/x2/confirm"
        ? [
            200,
            exitOf({
              ...DETAIL.x2!,
              status: "confirmed",
              finalLastWorkingDay: "2027-02-08",
              version: '"2"',
            }),
          ]
        : undefined,
    );
    show(api);
    const sheet = await open("Rohan Das");
    await userEvent.click(
      await within(sheet).findByRole("button", { name: "Confirm terms" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "Confirm the exit's terms",
    });
    expect(
      (
        within(dialog).getByLabelText(
          /^Final last working day/,
        ) as HTMLInputElement
      ).value,
    ).toBe("2027-02-08");
    expect(
      within(dialog).getByText(
        "Notice owed: 60 days, to 30 Jan 2027 by notice.",
      ),
    ).toBeTruthy();
    await userEvent.clear(within(dialog).getByLabelText(/^Days waived/));
    await userEvent.type(within(dialog).getByLabelText(/^Days waived/), "2");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Confirm" }),
    );
    expect(
      within(dialog).getByText("Say why the days are waived."),
    ).toBeTruthy();
    await userEvent.type(
      within(dialog).getByLabelText(/^Waiver reason/),
      "Handover done early",
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Confirm" }),
    );
    expect(
      await screen.findByRole("status", { name: "Exit confirmed" }),
    ).toBeTruthy();
    const post = calls.find((c) => c.url === "/hr/exits/x2/confirm")!;
    expect(post.headers.get("If-Match")).toBe('"1"');
    expect(post.body).toEqual({
      separationType: "resignation",
      finalLastWorkingDay: "2027-02-08",
      waivedDays: 2,
      waiverReason: "Handover done early",
    });
  });

  it("cancels an exit only with a reason, and words the API's refusal", async () => {
    const { api, calls } = fake((c) =>
      c.url === "/hr/exits/x3/cancel"
        ? [409, { status: 409, code: "lwd_passed" }]
        : undefined,
    );
    show(api);
    const sheet = await open("Manoj Kumar");
    await userEvent.click(
      await within(sheet).findByRole("button", { name: "Cancel exit" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "Cancel Manoj Kumar's exit",
    });
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Cancel exit" }),
    );
    expect(within(dialog).getByText("Reason is required.")).toBeTruthy();
    await userEvent.type(
      within(dialog).getByRole("textbox", { name: /^Reason/ }),
      "Contract renewed",
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Cancel exit" }),
    );
    expect(
      await within(dialog).findByText(
        "The last working day has passed, so this exit can no longer be cancelled.",
      ),
    ).toBeTruthy();
    const post = calls.find((c) => c.url === "/hr/exits/x3/cancel")!;
    expect(post.headers.get("If-Match")).toBe('"2"');
    expect(post.body).toEqual({ reason: "Contract renewed" });
  });

  it("records the exit interview: date, notes and fit to rehire (L2366)", async () => {
    const saved = exitOf({
      interview: {
        interviewOn: "2026-12-12",
        notes: "Leaving for a larger role.",
        rehire: "review",
        updatedBy: "Priya Venkatesh",
        updatedAt: "2026-12-15T05:00:00Z",
      },
    });
    let done = false;
    const { api, calls } = fake((c) => {
      if (c.url === "/hr/exits/x1/interview")
        return ((done = true), [200, saved]);
      return done && c.url === "/hr/exits/x1"
        ? [200, saved, { etag: saved.version }]
        : undefined;
    });
    show(api);
    const sheet = await open("Kavya Iyer");
    await userEvent.click(
      within(sheet).getByRole("tab", { name: "Exit interview" }),
    );
    const kv = within(sheet).getByRole("region", { name: "Exit interview" });
    expect(within(kv).getByText("Not scheduled yet")).toBeTruthy();
    expect(within(kv).getByText("Not decided")).toBeTruthy();
    await userEvent.click(
      within(sheet).getByRole("button", { name: "Record interview" }),
    );
    const dialog = screen.getByRole("dialog", { name: "Exit interview" });
    await userEvent.type(
      within(dialog).getByLabelText("Interview date"),
      "2026-12-12",
    );
    await userEvent.type(
      within(dialog).getByLabelText("HR notes"),
      "Leaving for a larger role.",
    );
    await userEvent.click(
      within(
        within(dialog).getByRole("radiogroup", { name: "Fit to rehire" }),
      ).getByRole("radio", { name: "Review" }),
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Save interview" }),
    );
    expect(
      await screen.findByRole("status", {
        name: "Exit interview saved",
      }),
    ).toBeTruthy();
    expect(calls.find((c) => c.url === "/hr/exits/x1/interview")?.body).toEqual(
      {
        interviewOn: "2026-12-12",
        notes: "Leaving for a larger role.",
        rehire: "review",
      },
    );
    expect(within(sheet).getByText("12 Dec 2026")).toBeTruthy();
  });

  it("shows the terms the API gives under Details", async () => {
    show(fake().api);
    const sheet = await open("Kavya Iyer");
    await userEvent.click(within(sheet).getByRole("tab", { name: "Details" }));
    const kv = within(sheet).getByRole("region", { name: "Terms" });
    for (const t of [
      "Career growth",
      "Thank you for the last three years.",
      "60 days, to 30 Jan 2027",
      "15 Jan 2027",
      "29 Jan 2027",
      "1 day",
      "Yes",
      "Karthik Raman, 2 Dec 2026",
    ])
      expect(within(kv).getAllByText(t).length, t).toBeGreaterThan(0);
  });

  // IMP-126b: the Full & final tab (L2367) reads the exit's settlement only when opened.
  it("shows the exit's settlement under Full & final for exit managers", async () => {
    const { api, calls } = fake((c) =>
      c.url === "/hr/exits/x4/settlement"
        ? [200, settlementOf({ exitId: "x4", status: "settled" })]
        : undefined,
    );
    show(api);
    await userEvent.click(
      await screen.findByRole("radio", { name: /^All/ }),
    );
    const sheet = await open("Lalitha S");
    expect(calls.some((c) => c.url.endsWith("/settlement"))).toBe(false);
    await userEvent.click(within(sheet).getByRole("tab", { name: "Full & final" }));
    const box = await within(sheet).findByRole("region", { name: "Settlement" });
    expect(within(box).getByText("Net payable")).toBeTruthy();
    expect(within(box).getByText("Approved, to be paid")).toBeTruthy();
  });

  it("shows a clearer only the sheet's clearance and details, without HR's actions", async () => {
    const { api } = fake((c) =>
      c.url === "/hr/exits/x1"
        ? [
            200,
            exitOf({
              canConfirm: false,
              canCancel: false,
              reason: null,
              note: null,
              clearance: [
                item("it", { canChange: true }),
                item("finance"),
                item("manager"),
                item("hr"),
              ],
            }),
            { etag: '"4"' },
          ]
        : undefined,
    );
    show(api, false);
    await screen.findByRole("table", { name: "Exits" });
    expect(
      screen.queryByRole("button", { name: "Record separation" }),
    ).toBeNull();
    const sheet = await open("Kavya Iyer");
    expect(
      within(sheet)
        .getAllByRole("tab")
        .map((t) => t.textContent),
    ).toEqual(["Clearance", "Details"]);
    expect(
      await within(sheet).findByRole("button", { name: "Mark IT cleared" }),
    ).toBeTruthy();
    expect(
      within(sheet).queryByRole("button", { name: "Cancel exit" }),
    ).toBeNull();
    expect(within(sheet).queryByRole("button", { name: /terms/ })).toBeNull();
  });

  it("starts a separation from HR's form, with the design's checks after a submit attempt", async () => {
    const started = exitOf({
      ...ROWS[0]!,
      id: "x9",
      employee: {
        id: "e-arjun",
        employeeCode: "ATS-e-arjun",
        displayName: "Arjun Mehta",
      },
      separationType: "termination",
      status: "confirmed",
    });
    const { api, calls } = fake((c) =>
      c.method === "POST" && c.url === "/hr/exits" ? [201, started] : undefined,
    );
    show(api);
    await userEvent.click(
      await screen.findByRole("button", { name: "Record separation" }),
    );
    const form = await screen.findByRole("dialog", {
      name: "Initiate separation",
    });
    expect(within(form).getByText("Recorded in the audit log")).toBeTruthy();
    const people = within(form).getByLabelText(
      /^Employee/,
    ) as HTMLSelectElement;
    await waitFor(() =>
      expect([...people.options].map((o) => o.textContent)).toEqual([
        "Choose a person",
        "Arjun Mehta · ATS-e-arjun",
        "Nila Probation · ATS-e-nila",
      ]),
    );
    await userEvent.click(
      within(form).getByRole("button", { name: "Start separation" }),
    );
    expect(within(form).getByText("Employee is required.")).toBeTruthy();
    expect(
      within(form).getByText("Last working day is required."),
    ).toBeTruthy();
    expect(within(form).getByText("Reason is required.")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(people));
    await userEvent.selectOptions(people, "e-arjun");
    await userEvent.click(
      within(
        within(form).getByRole("radiogroup", { name: /^Separation type/ }),
      ).getByRole("radio", { name: "Termination" }),
    );
    await userEvent.type(
      within(form).getByLabelText(/^Last working day/),
      "2027-01-15",
    );
    await userEvent.type(
      within(form).getByLabelText(/^Reason/),
      "Role made redundant",
    );
    await userEvent.click(
      within(form).getByRole("button", { name: "Start separation" }),
    );
    expect(
      await screen.findByRole("status", { name: "Separation started" }),
    ).toBeTruthy();
    const post = calls.find(
      (c) => c.method === "POST" && c.url === "/hr/exits",
    )!;
    expect(post.headers.get("Idempotency-Key")).toBeTruthy();
    expect(post.body).toEqual({
      employeeId: "e-arjun",
      separationType: "termination",
      reason: "Role made redundant",
      note: null,
      finalLastWorkingDay: "2027-01-15",
      waivedDays: 0,
      waiverReason: null,
    });
  });

  it("opens the exit a link names (the employee record's link, ?exit=)", async () => {
    render(<HrExits api={fake().api} manages timeZone={TZ} openId="x3" />);
    expect(
      await screen.findByRole("dialog", { name: "Manoj Kumar" }),
    ).toBeTruthy();
  });

  it("fails with a retry, and says when there are no exits yet", async () => {
    let fail = true;
    const { api } = fake((c) =>
      fail && c.url === "/hr/exits" ? [500, { status: 500 }] : undefined,
    );
    const { unmount } = show(api);
    expect(screen.getByRole("status", { name: "Loading exits" })).toBeTruthy();
    expect(await screen.findByText(/Exits could not be loaded/)).toBeTruthy();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("table", { name: "Exits" })).toBeTruthy();
    unmount();
    show(
      fake((c) =>
        c.url === "/hr/exits"
          ? [
              200,
              overview([], {
                inProgress: 0,
                leavingThisMonth: 0,
                settling: 0,
                exitedLast12Months: 0,
              }),
            ]
          : undefined,
      ).api,
    );
    expect(await screen.findByText("No exits yet")).toBeTruthy();
  });
});
