// The directory's counts and joining dates (Employees.dc.html L1033-1036 the status segment's
// counts, L1307-1312 "Showing n of N", L2232 the Joined column; UX-B-009, UX-B-012, UX-B-013).
// GET /employees gives `total`, `statusCounts` and each person's `joiningDate` only sometimes:
// every one is optional, and without it the directory is as it was.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { EmployeeDirectory } from "./employees";

const ref = (id: string, name: string) => ({ id, name });
const person = (id: string, first: string, last: string, code: string, extra: object = {}) => ({
  id,
  employeeCode: code,
  firstName: first,
  lastName: last,
  preferredName: null,
  displayName: `${first} ${last}`,
  workEmail: `${first.toLowerCase()}@acube.example`,
  status: "active",
  position: { branch: ref("b1", "Chennai head office"), department: ref("d1", "Engineering"), designation: ref("g1", "Senior Engineer"), reportingManager: null },
  ...extra,
});
const divya = person("e-d", "Divya", "Natarajan", "ATS-000418", { joiningDate: "2021-07-12" });
const meena = person("e-m", "Meena", "Krishnan", "ATS-000291", { status: "probation" });
const ravi = person("e-n", "Ravi", "Shankar", "ATS-000688", { position: null });
const counts = { onboarding: 1, probation: 2, active: 10, on_notice: 0, exited: 4 };

/** Two people on the first page and one on the next; `extra` is what the list adds to each answer. */
function server(extra: (search: URLSearchParams) => object = () => ({})) {
  return routedApi((c) => {
    if (c.url === "/branches" || c.url === "/departments" || c.url === "/designations") return [200, { data: [] }];
    if (c.method !== "GET" || c.url !== "/employees") return [500];
    const q = new URLSearchParams(c.search);
    return q.get("cursor")
      ? [200, { data: [ravi], page: { limit: 2, nextCursor: null }, ...extra(q) }]
      : [200, { data: [divya, meena], page: { limit: 2, nextCursor: "n1" }, ...extra(q) }];
  });
}

afterEach(() => window.localStorage.clear());

describe("the directory's total (UX-B-009)", () => {
  it("says which of the matching people are on screen, a page at a time, both ways", async () => {
    const user = userEvent.setup();
    const { api } = server(() => ({ total: 214 }));
    const { container } = render(<EmployeeDirectory api={api} canViewRecords canManage={false} />);
    await screen.findByRole("table", { name: "Employees" });
    const directory = screen.getByRole("region", { name: "Directory" });
    expect(within(directory).getByText("Showing 1–2 of 214")).toBeTruthy();
    expect((within(directory).getByRole("button", { name: "Previous page" }) as HTMLButtonElement).disabled).toBe(true);
    expect(await axeViolations(container)).toEqual([]);
    await user.click(within(directory).getByRole("button", { name: "Next page" }));
    expect(await within(directory).findByText("Showing 3–3 of 214")).toBeTruthy();
    expect((within(directory).getByRole("button", { name: "Next page" }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(within(directory).getByRole("button", { name: "Previous page" }));
    expect(await within(directory).findByText("Showing 1–2 of 214")).toBeTruthy();
  });

  it("uses the total of the newest answer, and shows it in the card view too", async () => {
    const user = userEvent.setup();
    const { api } = server((q) => ({ total: q.get("cursor") ? 4 : 3 }));
    render(<EmployeeDirectory api={api} canViewRecords canManage={false} />);
    await screen.findByRole("table", { name: "Employees" });
    await user.click(screen.getByRole("button", { name: "Card view" }));
    expect(screen.getByText("Showing 1–2 of 3")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(await screen.findByText("Showing 3–3 of 4")).toBeTruthy();
  });

  it("says nothing of a total the list did not give, and never counts the loaded pages as one", async () => {
    const user = userEvent.setup();
    const { api } = server();
    render(<EmployeeDirectory api={api} canViewRecords canManage={false} />);
    await screen.findByRole("table", { name: "Employees" });
    expect(screen.queryByText(/^Showing/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Next page" }));
    await screen.findByRole("row", { name: /Ravi Shankar/ });
    expect(screen.queryByText(/^Showing/)).toBeNull();
    expect((screen.getByRole("button", { name: "Next page" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("the status segment's counts (UX-B-012)", () => {
  const texts = () => within(screen.getByRole("group", { name: "Status" })).getAllByRole("button").map((b) => b.textContent);
  // The figure as drawn: the count chip alone, without the words kept for screen readers.
  const chips = () =>
    within(screen.getByRole("group", { name: "Status" }))
      .getAllByRole("button")
      .map((b) => b.querySelector(".tabular-nums")?.textContent ?? null);

  it("shows how many people have each status, and all of them on All", async () => {
    const user = userEvent.setup();
    const { api, calls } = server(() => ({ statusCounts: counts }));
    const { container } = render(<EmployeeDirectory api={api} canViewRecords canManage={false} />);
    await screen.findByRole("table", { name: "Employees" });
    expect(chips()).toEqual(["17", "1", "10", "2", "0", "4"]);
    // Each button as a screen reader names it.
    const status = within(screen.getByRole("group", { name: "Status" }));
    for (const name of ["All, 17 people", "Joining, 1 person", "Active, 10 people", "Probation, 2 people", "On notice, 0 people", "Exited, 4 people"])
      expect(status.getByRole("button", { name })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    // The count is part of the button's name; the status still filters through the API.
    await user.click(screen.getByRole("button", { name: "Probation, 2 people" }));
    await waitFor(() => expect(new URLSearchParams(calls.filter((c) => c.url === "/employees").at(-1)!.search).get("status")).toBe("probation"));
    expect(screen.getByRole("button", { name: "Probation, 2 people" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("shows the counts of the newest answer after a search", async () => {
    const user = userEvent.setup();
    const { api } = server((q) => ({ statusCounts: q.get("q") ? { onboarding: 0, probation: 0, active: 1, on_notice: 0, exited: 0 } : counts }));
    render(<EmployeeDirectory api={api} canViewRecords canManage={false} />);
    await screen.findByRole("table", { name: "Employees" });
    await user.type(screen.getByRole("searchbox", { name: "Search employees" }), "div{Enter}");
    await waitFor(() => expect(chips()).toEqual(["1", "0", "1", "0", "0", "0"]));
  });

  it("has no counts when the list gives none", async () => {
    const { api } = server(() => ({ total: 3 }));
    render(<EmployeeDirectory api={api} canViewRecords canManage={false} />);
    await screen.findByRole("table", { name: "Employees" });
    expect(texts()).toEqual(["All", "Joining", "Active", "Probation", "On notice", "Exited"]);
    expect(chips()).toEqual([null, null, null, null, null, null]);
    expect(screen.getByRole("button", { name: "Probation" })).toBeTruthy();
  });
});

describe("the Joined column (UX-B-013)", () => {
  const heads = () => within(screen.getByRole("table", { name: "Employees" })).getAllByRole("columnheader").map((h) => h.textContent);

  it("shows the joining date where the list gives one, and a dash where it does not", async () => {
    const { api } = server();
    const { container } = render(<EmployeeDirectory api={api} canViewRecords canManage={false} />);
    const table = await screen.findByRole("table", { name: "Employees" });
    expect(heads()).toEqual(["Employee", "Department", "Designation", "Branch", "Manager", "Status", "Joined", "Open"]);
    expect(within(within(table).getByRole("row", { name: /Divya Natarajan/ })).getByText("12 Jul 2021")).toBeTruthy();
    // Meena's record is not the viewer's to read: the list leaves her date out.
    const cells = within(within(table).getByRole("row", { name: /Meena Krishnan/ })).getAllByRole("cell");
    expect(cells.at(-2)!.textContent).toBe("—");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("has no Joined column when no one on screen has a joining date", async () => {
    const { api } = routedApi((c) => {
      if (c.url === "/branches" || c.url === "/departments" || c.url === "/designations") return [200, { data: [] }];
      return [200, { data: [meena, ravi], page: { limit: 25, nextCursor: null } }];
    });
    render(<EmployeeDirectory api={api} canViewRecords={false} canManage={false} />);
    await screen.findByRole("table", { name: "Employees" });
    expect(heads()).toEqual(["Employee", "Department", "Designation", "Branch", "Manager", "Status"]);
    expect(screen.queryByText(/^Showing/)).toBeNull();
  });
});
