// UX-B-026 (owner decision D-80 (5)): job openings for holders of recruitment.manage: the list of
// open (or closed) openings, adding one, changing it, closing and reopening it. Openings only, never
// candidates. Fictional data only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { JobOpeningsPanel } from "./job-openings";

const ref = (id: string, name: string) => ({ id, name });
const opening = (over: Record<string, unknown> = {}) => ({
  id: "o1", title: "Senior Engineer", department: ref("d1", "Engineering"), branch: ref("b1", "Chennai"), designation: ref("g1", "Engineer"),
  positions: 2, status: "open", targetDate: "2027-02-01", createdAt: "2026-12-27T05:30:00Z", closedAt: null, version: '"o1v1"', ...over,
});
const active = (id: string, name: string) => ({ id, name, status: "active", version: '"1"' });

function server(on?: (c: Call) => Reply | undefined) {
  return routedApi((c) => {
    const special = on?.(c);
    if (special) return special;
    if (c.url === "/job-openings" && c.method === "GET") return [200, { data: c.search.includes("closed") ? [] : [opening()] }];
    if (c.url === "/departments") return [200, { data: [{ ...active("d1", "Engineering"), parentDepartmentId: null }] }];
    if (c.url === "/branches") return [200, { data: [{ ...active("b1", "Chennai"), code: "CHN", city: null, state: null, stateCode: null, defaultShiftId: null, headOffice: true }] }];
    if (c.url === "/designations") return [200, { data: [{ ...active("g1", "Engineer"), gradeId: null }] }];
    return [500];
  });
}

describe("job openings (UX-B-026)", () => {
  it("lists the open openings with their positions and target date", async () => {
    const { api } = server();
    const { container } = render(<JobOpeningsPanel api={api} />);
    const table = await screen.findByRole("table", { name: "Job openings" });
    const cells = within(within(table).getAllByRole("row")[1]!).getAllByRole("cell").map((c) => c.textContent);
    expect(cells.slice(0, 6)).toEqual(["Senior Engineer", "Engineering", "Chennai", "Engineer", "2", "1 Feb 2027"]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("adds an opening", async () => {
    const user = userEvent.setup();
    const { api, calls } = server((c) => (c.method === "POST" ? [201, opening({ id: "o2", title: "Analyst", positions: 1, designation: null, targetDate: null })] : undefined));
    render(<JobOpeningsPanel api={api} />);
    await screen.findByRole("table", { name: "Job openings" });
    await user.click(screen.getByRole("button", { name: "New opening" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(/^Title/), "Analyst");
    await user.selectOptions(within(dialog).getByLabelText(/^Department/), "d1");
    await user.selectOptions(within(dialog).getByLabelText(/^Branch/), "b1");
    await user.clear(within(dialog).getByLabelText(/^Positions/));
    await user.type(within(dialog).getByLabelText(/^Positions/), "1");
    await user.click(within(dialog).getByRole("button", { name: "Add opening" }));
    expect(await screen.findByRole("status", { name: "Opening added" })).toBeTruthy();
    expect(calls.find((c) => c.method === "POST")!.body).toEqual({ title: "Analyst", departmentId: "d1", branchId: "b1", designationId: null, positions: 1, targetDate: null });
  });

  it("refuses positions that are not 1 to 999 before asking the API", async () => {
    const user = userEvent.setup();
    const { api, calls } = server();
    render(<JobOpeningsPanel api={api} />);
    await screen.findByRole("table", { name: "Job openings" });
    await user.click(screen.getByRole("button", { name: "New opening" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(/^Title/), "Analyst");
    await user.selectOptions(within(dialog).getByLabelText(/^Department/), "d1");
    await user.selectOptions(within(dialog).getByLabelText(/^Branch/), "b1");
    await user.clear(within(dialog).getByLabelText(/^Positions/));
    await user.type(within(dialog).getByLabelText(/^Positions/), "0");
    await user.click(within(dialog).getByRole("button", { name: "Add opening" }));
    expect(await within(dialog).findByText("Enter 1 to 999.")).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("closes an opening, sending the whole opening at its version", async () => {
    const user = userEvent.setup();
    const { api, calls } = server((c) => (c.method === "PUT" ? [200, opening({ status: "closed", closedAt: "2026-12-27T06:00:00Z" })] : undefined));
    render(<JobOpeningsPanel api={api} />);
    await screen.findByRole("table", { name: "Job openings" });
    await user.click(screen.getByRole("button", { name: "Close Senior Engineer" }));
    expect(await screen.findByRole("status", { name: "Opening closed" })).toBeTruthy();
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.url).toBe("/job-openings/o1");
    expect(put.headers.get("If-Match")).toBe('"o1v1"');
    expect(put.body).toEqual({ title: "Senior Engineer", departmentId: "d1", branchId: "b1", designationId: "g1", positions: 2, targetDate: "2027-02-01", status: "closed" });
  });

  it("shows the closed openings on asking, each with Reopen", async () => {
    const user = userEvent.setup();
    const { api, calls } = server((c) => (c.url === "/job-openings" && c.method === "GET" && c.search.includes("closed") ? [200, { data: [opening({ status: "closed", closedAt: "2026-12-20T05:30:00Z" })] }] : undefined));
    render(<JobOpeningsPanel api={api} />);
    await screen.findByRole("table", { name: "Job openings" });
    await user.click(screen.getByRole("radio", { name: "Closed" }));
    expect(await screen.findByRole("button", { name: "Reopen Senior Engineer" })).toBeTruthy();
    expect(calls.some((c) => c.url === "/job-openings" && c.search === "?status=closed")).toBe(true);
  });
});
