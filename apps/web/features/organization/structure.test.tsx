// Organisation · branches, departments and designations (02-02, 02-03; ORG-004 to ORG-006):
// lists, add and edit through the API, refusals on the right field, and read-only
// access without organization.structure.manage.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { BranchesPanel, DepartmentsPanel, DesignationsPanel } from "./structure";

const chennai = { id: "b1", code: "CHN", name: "Chennai head office", city: "Chennai", state: "Tamil Nadu", status: "active", version: '"11"' };
const blr = { id: "b2", code: "BLR", name: "Bengaluru", city: "Bengaluru", state: "Karnataka", status: "inactive", version: '"12"' };

function store<T extends { id: string }>(path: string, initial: T[], onWrite?: (c: Call) => Reply | undefined) {
  let rows = [...initial];
  return routedApi((c) => {
    const special = onWrite?.(c);
    if (special) return special;
    if (c.method === "GET" && c.url === path) return [200, { data: rows }];
    if (c.method === "POST" && c.url === path) {
      const row = { id: `n${rows.length}`, status: "active", version: '"1"', parentDepartmentId: null, city: null, state: null, ...(c.body as object) } as unknown as T;
      rows = [...rows, row];
      return [201, row];
    }
    if (c.method === "PATCH" && c.url.startsWith(path + "/")) {
      const id = c.url.slice(path.length + 1);
      rows = rows.map((r) => (r.id === id ? { ...r, ...(c.body as object), version: '"99"' } : r));
      return [200, rows.find((r) => r.id === id)];
    }
    return [500];
  });
}

describe("BranchesPanel", () => {
  it("lists branches as cards with their code, place and status", async () => {
    const { api } = store("/branches", [chennai, blr]);
    const { container } = render(<BranchesPanel api={api} canManage />);
    const list = await screen.findByRole("list", { name: "Branches" });
    const cards = within(list).getAllByRole("listitem");
    expect(cards).toHaveLength(2);
    expect(within(cards[0]!).getByRole("heading", { name: "Chennai head office" })).toBeTruthy();
    expect(within(cards[0]!).getByText("CHN")).toBeTruthy();
    expect(within(cards[1]!).getByText("Inactive")).toBeTruthy();
    expect(screen.getByText("2 branches")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("adds a branch, upper-casing the code, and shows it", async () => {
    const user = userEvent.setup();
    const { api, calls } = store("/branches", [chennai]);
    render(<BranchesPanel api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: "Add branch" }));
    const dialog = screen.getByRole("dialog", { name: "Add branch" });
    await user.type(within(dialog).getByLabelText(/Code/), "cbe");
    await user.type(within(dialog).getByLabelText("Name"), "Coimbatore");
    await user.type(within(dialog).getByLabelText("City"), "Coimbatore");
    await user.click(within(dialog).getByRole("button", { name: "Add branch" }));
    expect(await screen.findByRole("heading", { name: "Coimbatore" })).toBeTruthy();
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ code: "CBE", name: "Coimbatore", city: "Coimbatore" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("asks for required fields before calling the API", async () => {
    const user = userEvent.setup();
    const { api, calls } = store("/branches", []);
    render(<BranchesPanel api={api} canManage />);
    await screen.findByText("No branches yet");
    await user.click(screen.getByRole("button", { name: "Add branch" }));
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Add branch" }));
    expect(within(dialog).getByText("Enter code.")).toBeTruthy();
    expect(within(dialog).getByText("Enter name.")).toBeTruthy();
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);
  });

  it("puts a duplicate code on the code field", async () => {
    const user = userEvent.setup();
    const { api } = store("/branches", [chennai], (c) => (c.method === "POST" ? [409, { status: 409, code: "duplicate_code" }] : undefined));
    render(<BranchesPanel api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: "Add branch" }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText(/Code/), "CHN");
    await user.type(within(dialog).getByLabelText("Name"), "Again");
    await user.click(within(dialog).getByRole("button", { name: "Add branch" }));
    expect(await within(dialog).findByText("Another branch already uses this code.")).toBeTruthy();
    expect(within(dialog).getByLabelText(/Code/).getAttribute("aria-invalid")).toBe("true");
  });

  it("edits with the row's version, clearing an emptied field", async () => {
    const user = userEvent.setup();
    const { api, calls } = store("/branches", [chennai]);
    render(<BranchesPanel api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: "Edit branch Chennai head office" }));
    const dialog = screen.getByRole("dialog", { name: "Edit Chennai head office" });
    expect(within(dialog).queryByLabelText(/Code/)).toBeNull();
    await user.clear(within(dialog).getByLabelText("City"));
    await user.selectOptions(within(dialog).getByLabelText("Status"), "inactive");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    const patch = calls.find((c) => c.method === "PATCH")!;
    expect(patch.url).toBe("/branches/b1");
    expect(patch.headers.get("if-match")).toBe('"11"');
    expect(patch.body).toEqual({ name: "Chennai head office", city: null, state: "Tamil Nadu", status: "inactive" });
    expect(await screen.findByText("Inactive")).toBeTruthy();
  });

  it("explains a change made meanwhile", async () => {
    const user = userEvent.setup();
    const { api } = store("/branches", [chennai], (c) => (c.method === "PATCH" ? [412, { status: 412 }] : undefined));
    render(<BranchesPanel api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: "Edit branch Chennai head office" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect((await screen.findByRole("alert")).textContent).toMatch("Someone else changed this record");
  });

  it("is read-only without the manage permission", async () => {
    const { api } = store("/branches", [chennai]);
    render(<BranchesPanel api={api} canManage={false} />);
    await screen.findByRole("heading", { name: "Chennai head office" });
    expect(screen.queryByRole("button", { name: /Add branch|Edit/ })).toBeNull();
  });

  it("shows a failed load with a retry", async () => {
    let fail = true;
    const { api } = routedApi(() => (fail ? [500] : [200, { data: [chennai] }]));
    const user = userEvent.setup();
    render(<BranchesPanel api={api} canManage />);
    expect((await screen.findByRole("alert")).textContent).toMatch("Something went wrong");
    fail = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Chennai head office" })).toBeTruthy();
  });

  it("says when access is missing", async () => {
    const { api } = routedApi(() => [403, { status: 403 }]);
    render(<BranchesPanel api={api} canManage />);
    expect((await screen.findByRole("alert")).textContent).toMatch("You don't have permission");
  });
});

describe("DepartmentsPanel", () => {
  const eng = { id: "d1", name: "Engineering", parentDepartmentId: null, status: "active", version: '"3"' };
  const qa = { id: "d2", name: "Quality Assurance", parentDepartmentId: "d1", status: "active", version: '"4"' };

  it("shows each department with its parent", async () => {
    const { api } = store("/departments", [qa, eng]);
    const { container } = render(<DepartmentsPanel api={api} canManage />);
    const table = await screen.findByRole("table", { name: "Departments" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getByRole("rowheader").textContent)).toEqual(["Engineering", "Quality Assurance"]);
    expect(within(rows[1]!).getByText("Engineering")).toBeTruthy();
    expect(within(rows[0]!).getByText("Top level")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("adds a sub-department", async () => {
    const user = userEvent.setup();
    const { api, calls } = store("/departments", [eng]);
    render(<DepartmentsPanel api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: "Add department" }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText("Name"), "Platform");
    await user.selectOptions(within(dialog).getByLabelText("Part of"), "d1");
    await user.click(within(dialog).getByRole("button", { name: "Add department" }));
    expect(await screen.findByRole("rowheader", { name: "Platform" })).toBeTruthy();
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ name: "Platform", parentDepartmentId: "d1" });
  });

  it("does not offer a department as its own parent, and shows a cycle on the parent field", async () => {
    const user = userEvent.setup();
    const { api, calls } = store("/departments", [eng, qa], (c) =>
      c.method === "PATCH" ? [422, { status: 422, errors: [{ pointer: "/parentDepartmentId", code: "cycle" }] }] : undefined,
    );
    render(<DepartmentsPanel api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: "Edit Engineering" }));
    const dialog = screen.getByRole("dialog");
    const parent = within(dialog).getByLabelText("Part of");
    expect(within(parent).queryByRole("option", { name: "Engineering" })).toBeNull();
    await user.selectOptions(parent, "d2");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(await within(dialog).findByText(/cannot sit under itself/)).toBeTruthy();
    expect(calls.find((c) => c.method === "PATCH")?.headers.get("if-match")).toBe('"3"');
  });

  it("keeps an inactive current parent selectable, so other edits still save", async () => {
    const user = userEvent.setup();
    const old = { ...eng, status: "inactive" };
    const { api, calls } = store("/departments", [old, qa]);
    render(<DepartmentsPanel api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: "Edit Quality Assurance" }));
    const parent = screen.getByLabelText("Part of") as HTMLSelectElement;
    expect(parent.value).toBe("d1");
    expect(parent.selectedOptions[0]?.textContent).toBe("Engineering (inactive)");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await screen.findByRole("table");
    expect(calls.find((c) => c.method === "PATCH")?.body).toMatchObject({ parentDepartmentId: "d1" });
  });

  it("moves a department to the top level with null", async () => {
    const user = userEvent.setup();
    const { api, calls } = store("/departments", [eng, qa]);
    render(<DepartmentsPanel api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: "Edit Quality Assurance" }));
    await user.selectOptions(screen.getByLabelText("Part of"), "");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await screen.findAllByText("Top level");
    expect(calls.find((c) => c.method === "PATCH")?.body).toMatchObject({ parentDepartmentId: null });
  });
});

describe("DesignationsPanel", () => {
  it("adds and renames designations; a duplicate name is refused on the field", async () => {
    const user = userEvent.setup();
    const { api, calls } = store("/designations", [{ id: "g1", name: "Engineer", status: "active", version: '"2"' }], (c) =>
      c.method === "POST" && (c.body as { name: string }).name === "engineer" ? [409, { status: 409, code: "duplicate_name" }] : undefined,
    );
    render(<DesignationsPanel api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: "Add designation" }));
    let dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText("Name"), "engineer");
    await user.click(within(dialog).getByRole("button", { name: "Add designation" }));
    expect(await within(dialog).findByText("This name is already in use.")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

    await user.click(screen.getByRole("button", { name: "Edit Engineer" }));
    dialog = screen.getByRole("dialog");
    await user.clear(within(dialog).getByLabelText("Name"));
    await user.type(within(dialog).getByLabelText("Name"), "Software Engineer");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(await screen.findByRole("rowheader", { name: "Software Engineer" })).toBeTruthy();
    expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ name: "Software Engineer", status: "active" });
  });
});
