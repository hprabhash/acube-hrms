// Organisation · branches, departments and designations (02-02, 02-03; ORG-004 to ORG-006):
// lists, add and edit through the API, refusals on the right field, and read-only
// access without organization.structure.manage.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { BranchesPanel, DepartmentsPanel, DesignationsAndGrades, DesignationsPanel, GradesPanel } from "./structure";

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

  it("shows the branch's state rules and shift, and sets the shift from the drawer (IMP-147)", async () => {
    const user = userEvent.setup();
    const shifts = {
      data: [
        { id: "s1", name: "General", kind: "fixed", startTime: "09:00", endTime: "18:00", breakMinutes: 60, weekdays: [1, 2, 3, 4, 5], coreStart: null, coreEnd: null, netMinutes: 480, crossesMidnight: false, active: true, source: null, branches: [], version: '"1"' },
        { id: "s2", name: "Late", kind: "fixed", startTime: "11:00", endTime: "20:00", breakMinutes: 60, weekdays: [1, 2, 3, 4, 5], coreStart: null, coreEnd: null, netMinutes: 480, crossesMidnight: false, active: true, source: null, branches: [], version: '"1"' },
      ],
      rules: [],
    };
    let put: unknown = null;
    const { api, calls } = store("/branches", [{ ...chennai, stateCode: "IN-TN", defaultShiftId: "s1" }, { ...blr, state: "Kerala", stateCode: null, defaultShiftId: null }], (c) => {
      if (c.method === "GET" && c.url === "/shifts") return [200, shifts];
      if (c.method === "PUT" && c.url === "/branches/b1/default-shift") {
        put = c.body;
        return [200, { ...chennai, stateCode: "IN-TN", defaultShiftId: "s2" }];
      }
      return undefined;
    });
    render(<BranchesPanel api={api} canManage canSetShift />);
    const list = await screen.findByRole("list", { name: "Branches" });
    const cards = within(list).getAllByRole("listitem");
    expect(await within(cards[0]!).findByText("General · 09:00–18:00")).toBeTruthy();
    expect(within(cards[0]!).getByText("Tamil Nadu limits")).toBeTruthy();
    expect(within(cards[1]!).getByText("Not recognised: company values")).toBeTruthy();
    expect(within(cards[1]!).getByText("No shift")).toBeTruthy();
    await user.click(within(cards[0]!).getByRole("button", { name: /Edit branch/ }));
    const dialog = screen.getByRole("dialog");
    await user.selectOptions(within(dialog).getByLabelText("Default shift"), "s2");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(put).toEqual({ shiftId: "s2" }));
    // Only the shift changed: the branch itself is not patched.
    expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(0);
  });

  it("sets the shift before the details, with the version it returns; a refused shift saves nothing (Codex IMP-147)", async () => {
    const user = userEvent.setup();
    const shifts = {
      data: [{ id: "s2", name: "Long", kind: "fixed", startTime: "08:00", endTime: "19:00", breakMinutes: 60, weekdays: [1, 2, 3, 4, 5], coreStart: null, coreEnd: null, netMinutes: 600, crossesMidnight: false, active: true, source: null, branches: [], version: '"1"' }],
      rules: [],
    };
    let refuse = true;
    const { api, calls } = store("/branches", [{ ...chennai, stateCode: "IN-TN", defaultShiftId: null }], (c) => {
      if (c.method === "GET" && c.url === "/shifts") return [200, shifts];
      if (c.method === "PUT" && c.url === "/branches/b1/default-shift")
        return refuse
          ? [422, { type: "/problems/validation-failed", title: "Some fields need attention", status: 422, code: "validation_failed", errors: [{ pointer: "/shiftId", code: "daily_cap", message: "Too long." }] }]
          : [200, { ...chennai, stateCode: "IN-TN", defaultShiftId: "s2", version: '"50"' }];
      return undefined;
    });
    render(<BranchesPanel api={api} canManage canSetShift />);
    await user.click(await screen.findByRole("button", { name: /Edit branch/ }));
    const dialog = screen.getByRole("dialog");
    await user.clear(within(dialog).getByLabelText("City"));
    await user.type(within(dialog).getByLabelText("City"), "Guindy");
    await user.selectOptions(within(dialog).getByLabelText("Default shift"), "s2");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(await within(dialog).findByText(/longer than this state's daily limit/)).toBeTruthy();
    expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(0);
    refuse = false;
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(1));
    const patch = calls.find((c) => c.method === "PATCH")!;
    expect(patch.headers.get("If-Match")).toBe('"50"');
    expect(patch.body).toMatchObject({ city: "Guindy" });
  });

  it("after the shift is set and the details fail, a retry sends the details only, with the new version", async () => {
    const user = userEvent.setup();
    const shifts = { data: [{ id: "s2", name: "Late", kind: "fixed", startTime: "11:00", endTime: "20:00", breakMinutes: 60, weekdays: [1, 2, 3, 4, 5], coreStart: null, coreEnd: null, netMinutes: 480, crossesMidnight: false, active: true, source: null, branches: [], version: '"1"' }], rules: [] };
    let patches = 0;
    const { api, calls } = store("/branches", [{ ...chennai, stateCode: "IN-TN", defaultShiftId: null }], (c) => {
      if (c.method === "GET" && c.url === "/shifts") return [200, shifts];
      if (c.method === "PUT" && c.url === "/branches/b1/default-shift") return [200, { ...chennai, stateCode: "IN-TN", defaultShiftId: "s2", version: '"50"' }];
      if (c.method === "PATCH" && patches++ === 0) return [422, { type: "/problems/validation-failed", title: "Some fields need attention", status: 422, code: "validation_failed", errors: [{ pointer: "/city", code: "too_long", message: "Too long." }] }];
      return undefined;
    });
    render(<BranchesPanel api={api} canManage canSetShift />);
    await user.click(await screen.findByRole("button", { name: /Edit branch/ }));
    const dialog = screen.getByRole("dialog");
    await user.clear(within(dialog).getByLabelText("City"));
    await user.type(within(dialog).getByLabelText("City"), "Guindy");
    await user.selectOptions(within(dialog).getByLabelText("Default shift"), "s2");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(patches).toBe(1));
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(patches).toBe(2));
    expect(calls.filter((c) => c.method === "PUT")).toHaveLength(1);
    expect(calls.filter((c) => c.method === "PATCH")[1]!.headers.get("If-Match")).toBe('"50"');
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

  it("finds departments by name and by what they are part of (UX-B-027)", async () => {
    const user = userEvent.setup();
    const ops = { id: "d3", name: "Operations", parentDepartmentId: null, status: "active", version: '"5"' };
    const { api } = store("/departments", [qa, eng, ops]);
    render(<DepartmentsPanel api={api} canManage />);
    const table = await screen.findByRole("table", { name: "Departments" });
    const names = () => within(table).queryAllByRole("rowheader").map((r) => r.textContent);
    // UX-B-009: the footer says how many of the whole list are shown (the list is not paged).
    expect(screen.getByText("Showing 3 of 3 departments")).toBeTruthy();
    await user.type(screen.getByRole("searchbox", { name: "Search departments" }), "qual");
    expect(names()).toEqual(["Quality Assurance"]);
    expect(screen.getByText("Showing 1 of 3 departments")).toBeTruthy();
    await user.clear(screen.getByRole("searchbox", { name: "Search departments" }));
    const filter = screen.getByRole("button", { name: "Filter" });
    filter.focus();
    await user.keyboard("{Enter}");
    await screen.findByRole("menuitem", { name: /Part of/ });
    await user.keyboard("{ArrowRight}");
    await user.click(await screen.findByRole("menuitemcheckbox", { name: /Top level/ }));
    await user.keyboard("{Escape}{Escape}");
    expect(names()).toEqual(["Engineering", "Operations"]);
    await user.type(screen.getByRole("searchbox", { name: "Search departments" }), "zzz");
    expect(within(table).getByText("No department matches")).toBeTruthy();
  });

  it("shows each department's headcount with a meter against the largest (UX-B-027)", async () => {
    const ops = { id: "d3", name: "Operations", parentDepartmentId: null, status: "active", version: '"5"' };
    const { api } = store("/departments", [{ ...qa, headcount: 3 }, { ...eng, headcount: 12 }, { ...ops, headcount: 0 }, { id: "d4", name: "Payroll", parentDepartmentId: null, status: "active", version: '"6"', headcount: 1 }]);
    const { container } = render(<DepartmentsPanel api={api} canManage />);
    const table = await screen.findByRole("table", { name: "Departments" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Department", "Part of", "Headcount", "Status", "Actions"]);
    const cell = (name: string) => within(within(table).getAllByRole("row").find((r) => within(r).queryByRole("rowheader")?.textContent === name)!).getAllByRole("cell")[1]!;
    const meter = (name: string) => cell(name).querySelector<HTMLElement>("span[style]")?.style.width;
    expect(cell("Engineering").textContent).toBe("12 people");
    expect(meter("Engineering")).toBe("100%");
    expect(cell("Quality Assurance").textContent).toBe("3 people");
    expect(meter("Quality Assurance")).toBe("25%");
    expect(cell("Payroll").textContent).toBe("1 person");
    expect(cell("Operations").textContent).toBe("0 people");
    expect(meter("Operations")).toBe("0%");
    // The figure is the department's own people: the list does not add sub-departments in.
    expect(screen.getByText(/sub-departments are counted on their own rows/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("has no headcount column when the list gives none", async () => {
    const { api } = store("/departments", [qa, eng]);
    render(<DepartmentsPanel api={api} canManage />);
    const table = await screen.findByRole("table", { name: "Departments" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Department", "Part of", "Status", "Actions"]);
    expect(screen.queryByText(/sub-departments/)).toBeNull();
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

// IMP-145 (ORG-005): grades by level with their designations and people; a designation links a
// grade. Z-41b changed the band column: bands exist now as pay data kept on Payroll settings, so
// the column says where they live (it said "waits for BR-PAY-002" before).
const g1 = { id: "gr1", code: "G1", name: "Associate", level: 1, status: "active", designations: [{ id: "d9", name: "Intern" }], people: 3, version: '"3"' };
const g2 = { id: "gr2", code: "G2", name: "Engineer I", level: 2, status: "inactive", designations: [], people: 0, version: '"4"' };

function gradeServer(onWrite?: (c: Call) => Reply | undefined) {
  let grades = [g1, g2];
  let desigs = [
    { id: "d1", name: "Engineer", status: "active", gradeId: null as string | null, version: '"2"' },
    { id: "d9", name: "Intern", status: "active", gradeId: "gr1", version: '"5"' },
  ];
  return routedApi((c) => {
    const special = onWrite?.(c);
    if (special) return special;
    if (c.method === "GET" && c.url === "/grades") return [200, { data: grades, ctcBand: { status: "payroll_only", note: "Pay data · set in Payroll settings" } }];
    if (c.method === "GET" && c.url === "/designations") return [200, { data: desigs }];
    if (c.method === "POST" && c.url === "/grades") {
      const row = { id: "gr3", status: "active", designations: [], people: 0, version: '"1"', ...(c.body as object) } as unknown as typeof g1;
      grades = [...grades, row];
      return [201, row];
    }
    if (c.method === "PATCH" && c.url.startsWith("/grades/")) {
      const id = c.url.slice("/grades/".length);
      grades = grades.map((g) => (g.id === id ? { ...g, ...(c.body as object), version: '"8"' } : g));
      return [200, grades.find((g) => g.id === id)];
    }
    if (c.method === "PATCH" && c.url.startsWith("/designations/")) {
      const id = c.url.slice("/designations/".length);
      desigs = desigs.map((d) => (d.id === id ? { ...d, ...(c.body as object), version: '"9"' } : d));
      return [200, desigs.find((d) => d.id === id)];
    }
    return [500];
  });
}

describe("GradesPanel", () => {
  it("lists grades with their designations, people and no CTC band", async () => {
    const { api } = gradeServer();
    const { container } = render(<GradesPanel api={api} canManage />);
    const table = await screen.findByRole("table", { name: "Grades" });
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(3);
    expect(within(rows[1]!).getByRole("rowheader", { name: /G1 Associate/ })).toBeTruthy();
    expect(within(rows[1]!).getByText("Intern")).toBeTruthy();
    expect(within(rows[1]!).getByText("3 people")).toBeTruthy();
    expect(within(rows[1]!).getByText("Pay data · set in Payroll settings")).toBeTruthy();
    expect(within(rows[2]!).getByText("No designations")).toBeTruthy();
    expect(within(rows[2]!).getByText("Inactive")).toBeTruthy();
    expect(screen.getByText(/CTC bands are pay data: payroll settings managers set them on Payroll settings/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("adds a grade with code, name and level, and a taken code is refused on its field", async () => {
    const user = userEvent.setup();
    const { api, calls } = gradeServer((c) =>
      c.method === "POST" && (c.body as { code: string }).code === "G1"
        ? [422, { status: 422, code: "validation_failed", errors: [{ pointer: "/code", code: "duplicate", message: "taken" }] }]
        : undefined,
    );
    render(<GradesPanel api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: "Add grade" }));
    const dialog = screen.getByRole("dialog", { name: "Add grade" });
    expect(within(dialog).queryByLabelText(/CTC/)).toBeNull();
    await user.type(within(dialog).getByLabelText(/Grade code/), "g1");
    await user.type(within(dialog).getByLabelText("Band name"), "Associate");
    await user.type(within(dialog).getByLabelText("Level"), "1");
    await user.click(within(dialog).getByRole("button", { name: "Save grade" }));
    expect(await within(dialog).findByText("This grade code is already in use.")).toBeTruthy();
    await user.clear(within(dialog).getByLabelText(/Grade code/));
    await user.type(within(dialog).getByLabelText(/Grade code/), "g3");
    await user.clear(within(dialog).getByLabelText("Level"));
    await user.type(within(dialog).getByLabelText("Level"), "3");
    await user.click(within(dialog).getByRole("button", { name: "Save grade" }));
    expect(await screen.findByRole("rowheader", { name: /G3 Associate/ })).toBeTruthy();
    expect(calls.filter((c) => c.method === "POST").at(-1)!.body).toEqual({ code: "G3", name: "Associate", level: 3 });
  });

  it("asks for a whole level from 0 to 99 before calling the API", async () => {
    const user = userEvent.setup();
    const { api, calls } = gradeServer();
    render(<GradesPanel api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: "Add grade" }));
    const dialog = screen.getByRole("dialog", { name: "Add grade" });
    await user.type(within(dialog).getByLabelText(/Grade code/), "G9");
    await user.type(within(dialog).getByLabelText("Band name"), "Head");
    await user.type(within(dialog).getByLabelText("Level"), "120");
    await user.click(within(dialog).getByRole("button", { name: "Save grade" }));
    expect(await within(dialog).findByText("Give a whole number from 0 to 99.")).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("edits a grade's name and status with its version", async () => {
    const user = userEvent.setup();
    const { api, calls } = gradeServer();
    render(<GradesPanel api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: "Edit G2" }));
    const dialog = screen.getByRole("dialog", { name: "Edit G2" });
    await user.selectOptions(within(dialog).getByLabelText("Status"), "active");
    await user.click(within(dialog).getByRole("button", { name: "Save grade" }));
    const patch = calls.find((c) => c.method === "PATCH")!;
    expect(patch.headers.get("If-Match")).toBe('"4"');
    expect(patch.body).toEqual({ code: "G2", name: "Engineer I", level: 2, status: "active" });
  });

  it("is read-only without the manage permission", async () => {
    const { api } = gradeServer();
    render(<GradesPanel api={api} canManage={false} />);
    await screen.findByRole("table", { name: "Grades" });
    expect(screen.queryByRole("button", { name: "Add grade" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Edit G/ })).toBeNull();
  });
});

describe("DesignationsPanel grades", () => {
  it("shows each designation's grade and links an active one, sending the grade only when it changes", async () => {
    const user = userEvent.setup();
    const { api, calls } = gradeServer();
    render(<DesignationsPanel api={api} canManage />);
    const table = await screen.findByRole("table", { name: "Designations" });
    expect(within(table).getByRole("columnheader", { name: "Grade" })).toBeTruthy();
    expect(await within(table).findByText("G1 Associate")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Edit Engineer" }));
    const dialog = screen.getByRole("dialog");
    const select = within(dialog).getByLabelText("Grade") as HTMLSelectElement;
    // The inactive G2 is not offered for a new link.
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(["No grade", "G1 Associate"]);
    await user.selectOptions(select, "gr1");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(calls.find((c) => c.method === "PATCH")!.body).toEqual({ name: "Engineer", status: "active", gradeId: "gr1" });
  });
});
describe("DesignationsAndGrades", () => {
  it("offers a grade added on the same page and refreshes the grades after a designation changes", async () => {
    const user = userEvent.setup();
    const { api, calls } = gradeServer();
    render(<DesignationsAndGrades api={api} canManage canManageAll />);
    await user.click(await screen.findByRole("button", { name: "Add grade" }));
    const add = screen.getByRole("dialog", { name: "Add grade" });
    await user.type(within(add).getByLabelText(/Grade code/), "G3");
    await user.type(within(add).getByLabelText("Band name"), "Engineer II");
    await user.type(within(add).getByLabelText("Level"), "3");
    await user.click(within(add).getByRole("button", { name: "Save grade" }));
    await screen.findByRole("rowheader", { name: /G3 Engineer II/ });
    await user.click(screen.getByRole("button", { name: "Edit Engineer" }));
    const dialog = screen.getByRole("dialog", { name: "Edit Engineer" });
    await user.selectOptions(await within(dialog).findByRole("combobox", { name: "Grade" }), "gr3");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => {
      const patch = calls.findIndex((c) => c.method === "PATCH" && c.url === "/designations/d1");
      expect(patch).toBeGreaterThan(-1);
      expect(calls.slice(patch + 1).some((c) => c.method === "GET" && c.url === "/grades")).toBe(true);
    });
  });
  // KL-118: grades need organization.structure.manage for every branch (00067's write policy);
  // designations take any scope (00017). A branch-limited manager isn't offered what the API refuses.
  it("offers a branch-limited manager designations but not grades", async () => {
    const { api } = gradeServer();
    render(<DesignationsAndGrades api={api} canManage canManageAll={false} />);
    expect(await screen.findByRole("button", { name: "Add designation" })).toBeTruthy();
    await screen.findByRole("rowheader", { name: /G1 Associate/ });
    expect(screen.queryByRole("button", { name: "Add grade" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Edit G1/ })).toBeNull();
  });
});