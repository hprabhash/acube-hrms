// UX-C-033 (AttendanceAdmin.dc.html tbl L2270-2271): HR's corrections toolbar has one Filter tool
// with Type and Branch. The branch is the one GET /attendance/corrections sends on each correction;
// the filter works over the corrections the screen has loaded, offers the branches present, and
// says so while more can be loaded. Without a branch on any correction there is no Branch filter.
// Fictional data.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { AttendanceCorrections } from "./corrections";

const hq = { id: "b1", name: "Chennai HQ" };
const cbe = { id: "b2", name: "Coimbatore" };
const page = (data: unknown[], nextCursor: string | null = null) => ({ data, page: { limit: 25, nextCursor } });
const correction = (id: string, name: string, code: string, over: Record<string, unknown> = {}) => ({
  id,
  employee: { id: `e-${id}`, employeeCode: code, displayName: name },
  workDate: "2026-12-07",
  checkIn: "09:00",
  checkOut: "18:00",
  checkOutNextDay: false,
  secondStep: false,
  reason: "Forgot to check in",
  status: "pending",
  approvalRequestId: "ap1",
  decisionComment: null,
  createdAt: "2026-12-08T05:00:00Z",
  ...over,
});
const asha = correction("c1", "Asha A", "ATS-000001", { branch: hq, reason: "Missed check-in: the reader was down" });
const meena = correction("c2", "Meena K", "ATS-000003", { branch: cbe });
const ravi = correction("c3", "Ravi P", "ATS-000007");

const people = () =>
  within(screen.getByRole("table", { name: "Corrections" }))
    .getAllByRole("row")
    .slice(1)
    .map((r) => within(r).getByRole("link").textContent);
async function openField(user: ReturnType<typeof userEvent.setup>, field: RegExp) {
  screen.getByRole("button", { name: /^Filter/ }).focus();
  await user.keyboard("{Enter}");
  (await screen.findByRole("menuitem", { name: field })).focus();
  await user.keyboard("{ArrowRight}");
  return (await screen.findAllByRole("menuitemcheckbox")).map((o) => o.textContent);
}

describe("AttendanceCorrections: the Filter tool (UX-C-033)", () => {
  it("filters the corrections loaded by branch, from the branches present", async () => {
    const user = userEvent.setup();
    const { api, calls } = routedApi((c) => (c.url === "/attendance/corrections" ? [200, page([asha, meena, ravi])] : [500]));
    const { container } = render(<AttendanceCorrections api={api} />);
    const table = await screen.findByRole("table", { name: "Corrections" });
    // The branch is shown on the row it filters.
    expect(within(table).getAllByRole("row")[1]!.textContent).toContain("ATS-000001 · Chennai HQ");
    expect(within(table).getAllByRole("row")[3]!.textContent).not.toContain(" · ");
    screen.getByRole("button", { name: "Filter" }).focus();
    await user.keyboard("{Enter}");
    expect((await screen.findByRole("menuitem", { name: /Type/ })).querySelector("svg")).toBeTruthy();
    const branch = screen.getByRole("menuitem", { name: /Branch/ });
    expect(branch.querySelector("svg")).toBeTruthy();
    branch.focus();
    await user.keyboard("{ArrowRight}");
    // Every correction is loaded, so each branch says how many it has; one person has no branch today.
    expect((await screen.findAllByRole("menuitemcheckbox")).map((o) => o.textContent)).toEqual(["Chennai HQ1", "Coimbatore1", "No branch1"]);
    await user.click(screen.getByRole("menuitemcheckbox", { name: /^Coimbatore/ }));
    await user.keyboard("{Escape}{Escape}");
    await waitFor(() => expect(people()).toEqual(["Meena K"]));
    expect(screen.getByRole("button", { name: "Filter, 1 applied" })).toBeTruthy();
    // Nothing more was read: the filter is over what is loaded.
    expect(calls).toHaveLength(1);
    // Everything is loaded, so there is nothing to add about the rest.
    expect(screen.queryByText(/loaded so far/)).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
    await openField(user, /Branch/);
    await user.click(screen.getByRole("menuitemcheckbox", { name: /^No branch/ }));
    await user.keyboard("{Escape}{Escape}");
    await waitFor(() => expect(people()).toEqual(["Meena K", "Ravi P"]));
  });

  it("filters by type from the same menu", async () => {
    const user = userEvent.setup();
    const { api } = routedApi((c) => (c.url === "/attendance/corrections" ? [200, page([asha, meena, ravi])] : [500]));
    render(<AttendanceCorrections api={api} />);
    await screen.findByRole("table", { name: "Corrections" });
    expect(await openField(user, /Type/)).toEqual(["Missed check-in1", "Missed check-out0", "Wrong time0", "Location0", "Not given2"]);
    await user.click(screen.getByRole("menuitemcheckbox", { name: /^Missed check-in/ }));
    await user.keyboard("{Escape}{Escape}");
    await waitFor(() => expect(people()).toEqual(["Asha A"]));
    // With a branch as well: both must hold.
    await openField(user, /Branch/);
    await user.click(screen.getByRole("menuitemcheckbox", { name: /^Coimbatore/ }));
    await user.keyboard("{Escape}{Escape}");
    expect(await screen.findByText("No corrections match the search or filters.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Filter, 2 applied" })).toBeTruthy();
  });

  it("offers no Branch filter and shows no branch when the corrections carry none", async () => {
    const user = userEvent.setup();
    const bare = [asha, meena].map((c) => ({ ...c, branch: undefined }));
    const { api } = routedApi((c) => (c.url === "/attendance/corrections" ? [200, page(bare)] : [500]));
    render(<AttendanceCorrections api={api} />);
    const table = await screen.findByRole("table", { name: "Corrections" });
    expect(within(table).getAllByRole("row")[1]!.textContent).toContain("ATS-000001");
    expect(table.textContent).not.toContain(" · ");
    await user.click(screen.getByRole("button", { name: "Filter" }));
    expect(await screen.findByRole("menuitem", { name: /Type/ })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: /Branch/ })).toBeNull();
  });

  it("while more can be loaded, gives no counts and says the filter covers what is loaded", async () => {
    const user = userEvent.setup();
    const { api } = routedApi((c) => {
      if (c.url !== "/attendance/corrections") return [500];
      return c.search.includes("cursor=p2") ? [200, page([meena, ravi])] : [200, page([asha], "p2")];
    });
    render(<AttendanceCorrections api={api} />);
    await screen.findByRole("table", { name: "Corrections" });
    // Nothing is filtered yet: no note.
    expect(screen.queryByText(/loaded so far/)).toBeNull();
    // Only the branches of the corrections loaded are offered, and without a count of a part.
    expect(await openField(user, /Branch/)).toEqual(["Chennai HQ"]);
    await user.click(screen.getByRole("menuitemcheckbox", { name: "Chennai HQ" }));
    await user.keyboard("{Escape}{Escape}");
    expect(await screen.findByText("The search and filters cover the 1 correction loaded so far. Show more to include the rest.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Show more" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Show more" })).toBeNull());
    expect(screen.queryByText(/loaded so far/)).toBeNull();
    expect(people()).toEqual(["Asha A"]);
    expect(await openField(user, /Branch/)).toEqual(["Chennai HQ1", "Coimbatore1", "No branch1"]);
  });

  it("says the search covers what is loaded, too", async () => {
    const user = userEvent.setup();
    const { api } = routedApi((c) => (c.url === "/attendance/corrections" ? [200, page([asha, meena], "p2")] : [500]));
    render(<AttendanceCorrections api={api} />);
    await screen.findByRole("table", { name: "Corrections" });
    await user.type(screen.getByRole("searchbox", { name: "Search people" }), "meena");
    expect(await screen.findByText("The search and filters cover the 2 corrections loaded so far. Show more to include the rest.")).toBeTruthy();
    expect(people()).toEqual(["Meena K"]);
  });

  it("drops the branch picked when another status is shown, where other branches are present", async () => {
    const user = userEvent.setup();
    const { api } = routedApi((c) => {
      if (c.url !== "/attendance/corrections") return [500];
      return [200, page(c.search.includes("status=pending") ? [asha] : [asha, meena])];
    });
    render(<AttendanceCorrections api={api} />);
    await screen.findByRole("table", { name: "Corrections" });
    await openField(user, /Branch/);
    await user.click(screen.getByRole("menuitemcheckbox", { name: /^Chennai HQ/ }));
    await user.keyboard("{Escape}{Escape}");
    expect(screen.getByRole("button", { name: "Filter, 1 applied" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "All" }));
    await waitFor(() => expect(people()).toEqual(["Asha A", "Meena K"]));
    expect(screen.getByRole("button", { name: "Filter" })).toBeTruthy();
  });
});
