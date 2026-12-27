// The directory's row selection and bulk bar (Employees.dc.html L1103-1112 `.selbar`, L2233-2237
// the five actions; UX-B-013; owner decisions D-79 and D-80 (13)): each action is offered to those
// who may take it, sends the selected people (at most 200) and shows who was done and who was
// skipped with the reason.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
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
const divya = person("e-d", "Divya", "Natarajan", "ATS-000418");
const meena = person("e-m", "Meena", "Krishnan", "ATS-000291");
const ravi = person("e-r", "Ravi", "Shankar", "ATS-000688");

function server(on?: (c: Call) => Reply | undefined) {
  return routedApi((c) => {
    const special = on?.(c);
    if (special) return special;
    if (c.url === "/branches") return [200, { data: [{ id: "b1", name: "Chennai head office", status: "active" }, { id: "b2", name: "Pune", status: "active" }] }];
    if (c.url === "/departments" || c.url === "/designations") return [200, { data: [] }];
    if (c.method === "GET" && c.url === "/employees") return [200, { data: [divya, meena, ravi], page: { limit: 25, nextCursor: null }, total: 3 }];
    return [500];
  });
}

const all = { canManage: true, canAnnounce: true, canManageDocuments: true, canManageUsers: true };
const result = (rows: [string, string | null, string | null][]) => ({
  done: rows.filter((r) => !r[2]).length,
  skipped: rows.filter((r) => r[2]).length,
  announcementId: null,
  results: rows.map(([employeeId, name, reason]) => ({ employeeId, name, outcome: reason ? "skipped" : "done", reason })),
});

afterEach(() => window.localStorage.clear());

describe("the directory's bulk bar (UX-B-013)", () => {
  it("selects rows and offers the actions the viewer may take", async () => {
    const user = userEvent.setup();
    const { api } = server();
    const { container } = render(<EmployeeDirectory api={api} canViewRecords {...all} />);
    const table = await screen.findByRole("table", { name: "Employees" });
    expect(screen.queryByRole("toolbar", { name: /^Bulk actions/ })).toBeNull();
    await user.click(within(table).getByRole("checkbox", { name: "Select Divya Natarajan" }));
    await user.click(within(table).getByRole("checkbox", { name: "Select Meena Krishnan" }));
    const bar = screen.getByRole("toolbar", { name: "Bulk actions for 2 people" });
    expect(within(bar).getByText("2")).toBeTruthy();
    expect(within(bar).getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual(["Select all 3", "Announce", "Assign manager", "Move branch", "More actions", "Clear selection"]);
    expect(within(bar).getByRole("button", { name: "More actions" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    // The header box selects the whole list on screen, and clears it again.
    const head = within(table).getByRole("checkbox", { name: "Select all on screen" });
    await user.click(head);
    expect(screen.getByRole("toolbar", { name: "Bulk actions for 3 people" })).toBeTruthy();
    await user.click(head);
    expect(screen.queryByRole("toolbar", { name: /^Bulk actions/ })).toBeNull();
  });

  it("offers no selection to someone who may take none of the actions", async () => {
    const { api } = server();
    render(<EmployeeDirectory api={api} canViewRecords canManage={false} />);
    const table = await screen.findByRole("table", { name: "Employees" });
    expect(within(table).queryByRole("checkbox")).toBeNull();
  });

  it("moves the selected people to a branch from a date and lists those skipped", async () => {
    const user = userEvent.setup();
    const { api, calls } = server((c) =>
      c.method === "POST" && c.url === "/employees/bulk/branch" ? [200, result([["e-d", "Divya Natarajan", null], ["e-r", "Ravi Shankar", "same_branch"]])] : undefined,
    );
    render(<EmployeeDirectory api={api} canViewRecords canManage />);
    const table = await screen.findByRole("table", { name: "Employees" });
    await user.click(within(table).getByRole("checkbox", { name: "Select Divya Natarajan" }));
    await user.click(within(table).getByRole("checkbox", { name: "Select Ravi Shankar" }));
    await user.click(within(screen.getByRole("toolbar", { name: "Bulk actions for 2 people" })).getByRole("button", { name: "Move branch" }));
    const dialog = screen.getByRole("dialog", { name: "Move 2 people to a branch" });
    await user.selectOptions(within(dialog).getByLabelText("Branch"), "b2");
    await user.type(within(dialog).getByLabelText("Starts on"), "2027-01-01");
    await user.click(within(dialog).getByRole("button", { name: "Move 2 people" }));
    const post = calls.find((c) => c.method === "POST" && c.url === "/employees/bulk/branch")!;
    expect(post.body).toEqual({ employeeIds: ["e-d", "e-r"], branchId: "b2", effectiveFrom: "2027-01-01" });
    expect(post.headers.get("Idempotency-Key")).toBeTruthy();
    const done = await screen.findByRole("dialog", { name: "Moved 1 of 2" });
    expect(within(within(done).getByRole("list", { name: "Skipped" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Ravi ShankarAlready in that branch"]);
    await user.click(within(done).getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("toolbar", { name: /^Bulk actions/ })).toBeNull();
  });

  it("announces to the selected people, asks for a document and revokes access with a confirmation", async () => {
    const user = userEvent.setup();
    const { api, calls } = server((c) => {
      if (c.method !== "POST") return undefined;
      if (c.url === "/employees/bulk/announce") return [200, { ...result([["e-d", "Divya Natarajan", null]]), announcementId: "a1" }];
      if (c.url === "/employees/bulk/document-request") return [200, result([["e-d", "Divya Natarajan", "already_requested"]])];
      if (c.url === "/employees/bulk/revoke-access") return [200, result([["e-d", "Divya Natarajan", "no_exit_date"]])];
      return undefined;
    });
    render(<EmployeeDirectory api={api} canViewRecords {...all} />);
    const table = await screen.findByRole("table", { name: "Employees" });
    await user.click(within(table).getByRole("checkbox", { name: "Select Divya Natarajan" }));
    const bar = () => screen.getByRole("toolbar", { name: "Bulk actions for 1 person" });

    await user.click(within(bar()).getByRole("button", { name: "Announce" }));
    let dialog = screen.getByRole("dialog", { name: "Announce to 1 person" });
    await user.type(within(dialog).getByLabelText("Title"), "Team offsite");
    await user.type(within(dialog).getByLabelText("Message"), "On 9 January.");
    await user.click(within(dialog).getByRole("checkbox", { name: "Email it too" }));
    await user.click(within(dialog).getByRole("button", { name: "Send to 1 person" }));
    expect(calls.find((c) => c.url === "/employees/bulk/announce")!.body).toEqual({ employeeIds: ["e-d"], title: "Team offsite", body: "On 9 January.", emailRequested: true });
    await user.click(within(await screen.findByRole("dialog", { name: "Sent to 1 of 1" })).getByRole("button", { name: "Done" }));

    await user.click(within(table).getByRole("checkbox", { name: "Select Divya Natarajan" }));
    await user.click(within(bar()).getByRole("button", { name: "More actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Send document request" }));
    dialog = screen.getByRole("dialog", { name: "Ask 1 person for a document" });
    await user.selectOptions(within(dialog).getByLabelText("Document"), "address_proof");
    await user.click(within(dialog).getByRole("button", { name: "Send request" }));
    expect(calls.find((c) => c.url === "/employees/bulk/document-request")!.body).toEqual({ employeeIds: ["e-d"], documentType: "address_proof" });
    const asked = await screen.findByRole("dialog", { name: "Asked 0 of 1" });
    expect(within(asked).getByText("Already asked for this document")).toBeTruthy();
    await user.click(within(asked).getByRole("button", { name: "Done" }));

    await user.click(within(table).getByRole("checkbox", { name: "Select Divya Natarajan" }));
    await user.click(within(bar()).getByRole("button", { name: "More actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Revoke portal access" }));
    dialog = screen.getByRole("dialog", { name: "Revoke portal access for 1 person" });
    expect(within(dialog).getByText(/Only people with an exit date/)).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Revoke access" }));
    expect(calls.find((c) => c.url === "/employees/bulk/revoke-access")!.body).toEqual({ employeeIds: ["e-d"] });
    expect(within(await screen.findByRole("dialog", { name: "Revoked 0 of 1" })).getByText("No exit date: start the exit first")).toBeTruthy();
  });
});
