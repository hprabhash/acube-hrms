// Employees (03-02 directory, 01-02 a person's profile; HR-001 to HR-004, HR-016): the
// directory with search, status, branch and sort; adding a person; a profile with its details
// and position history; edits with the record's version; position changes from a date.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { EmployeeDirectory, EmployeeProfile } from "./employees";

const ref = (id: string, name: string) => ({ id, name });
const head = ref("b1", "Chennai head office");
const pune = ref("b2", "Pune");
const eng = ref("d1", "Engineering");
const qa = ref("d2", "Quality Assurance and Release Management");
const se = ref("g1", "Senior Engineer");
const karthik = { id: "e-k", employeeCode: "ATS-000002", displayName: "Karthik Raman" };
const summary = (id: string, first: string, last: string, code: string, extra: object = {}) => ({
  id,
  employeeCode: code,
  firstName: first,
  lastName: last,
  preferredName: null,
  displayName: `${first} ${last}`,
  workEmail: `${first.toLowerCase()}@acube.example`,
  status: "active",
  position: { branch: head, department: eng, designation: se, reportingManager: karthik },
  ...extra,
});
const divya = summary("e-d", "Divya", "Natarajan", "ATS-000418");
const meena = summary("e-m", "Meenakshi Sundaram", "Ramachandran Venkataraghavan", "ATS-000291", {
  status: "probation",
  position: { branch: pune, department: qa, designation: se, reportingManager: null },
});
const nobody = summary("e-n", "Ravi", "Shankar", "ATS-000688", { position: null, workEmail: null });
const branches = [
  { id: "b1", code: "CHN", name: "Chennai head office", city: null, state: null, status: "active", version: '"1"' },
  { id: "b2", code: "PUN", name: "Pune", city: null, state: null, status: "active", version: '"1"' },
  { id: "b3", code: "OLD", name: "Old office", city: null, state: null, status: "inactive", version: '"1"' },
];
const departments = [
  { id: "d1", name: "Engineering", parentDepartmentId: null, status: "active", version: '"1"' },
  { id: "d2", name: "Quality Assurance and Release Management", parentDepartmentId: null, status: "active", version: '"1"' },
];
const designations = [{ id: "g1", name: "Senior Engineer", status: "active", version: '"1"' }];
const record = {
  ...divya,
  middleName: null,
  mobilePhone: "+91 98401 23456",
  birthDate: "1995-03-14",
  gender: "female",
  joiningDate: "2021-07-12",
  exitDate: null,
  employmentType: "full_time",
  workPercent: 100,
  contractEnds: null,
  hasSignIn: true,
  signInStatus: "active",
  preferredName: "Divya N",
  displayName: "Divya N",
};
const positions = [
  { id: "p2", effectiveFrom: "2027-01-01", effectiveTo: null, branch: pune, department: eng, designation: se, reportingManager: karthik },
  { id: "p1", effectiveFrom: "2021-07-12", effectiveTo: "2027-01-01", branch: head, department: eng, designation: se, reportingManager: null },
];

function org(c: Call): Reply | undefined {
  if (c.url === "/branches") return [200, { data: branches }];
  if (c.url === "/departments") return [200, { data: departments }];
  if (c.url === "/designations") return [200, { data: designations }];
  return undefined;
}

function directoryServer(on?: (c: Call) => Reply | undefined) {
  return routedApi((c) => {
    const special = on?.(c) ?? org(c);
    if (special) return special;
    if (c.method === "GET" && c.url === "/employees") return [200, { data: [divya, meena, nobody], page: { limit: 25, nextCursor: null } }];
    return [500];
  });
}

describe("EmployeeDirectory", () => {
  it("lists people with their position, manager and status, linking to profiles", async () => {
    const { api } = directoryServer();
    const { container } = render(<EmployeeDirectory api={api} canViewRecords canManage={false} />);
    const table = await screen.findByRole("table", { name: "Employees" });
    const row = within(table).getByRole("row", { name: /Divya Natarajan/ });
    expect(row.textContent).toMatch(/ATS-000418/);
    expect(row.textContent).toMatch(/Engineering/);
    expect(row.textContent).toMatch(/Chennai head office/);
    expect(row.textContent).toMatch(/Karthik Raman/);
    expect(within(row).getByRole("link", { name: "Divya Natarajan" }).getAttribute("href")).toBe("/hr/employees/e-d");
    expect(within(table).getByRole("row", { name: /Ravi Shankar/ }).textContent).toMatch(/No position/);
    expect(within(table).getByRole("row", { name: /Meenakshi/ }).textContent).toMatch(/Probation/);
    expect(screen.queryByRole("button", { name: "Add employee" })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("calls a joiner's status Joining, and filters by it (IMP-122)", async () => {
    const user = userEvent.setup();
    const jaya = summary("e-j", "Jaya", "Joseph", "ATS-000901", { status: "onboarding" });
    const { api, calls } = directoryServer((c) => (c.method === "GET" && c.url === "/employees" ? [200, { data: [divya, jaya], page: { limit: 25, nextCursor: null } }] : undefined));
    render(<EmployeeDirectory api={api} canViewRecords canManage={false} />);
    const table = await screen.findByRole("table", { name: "Employees" });
    const row = within(table).getByRole("row", { name: /Jaya Joseph/ });
    expect(row.textContent).toMatch(/Joining/);
    expect(row.textContent).not.toMatch(/Onboarding/);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(expect.arrayContaining(["All", "Joining", "Active", "Probation", "On notice", "Exited"]));
    await user.click(screen.getByRole("button", { name: "Joining" }));
    expect(new URLSearchParams(calls.filter((c) => c.url === "/employees").at(-1)!.search).get("status")).toBe("onboarding");
  });

  it("without records access, names are not links", async () => {
    const { api } = directoryServer();
    render(<EmployeeDirectory api={api} canViewRecords={false} canManage={false} />);
    const table = await screen.findByRole("table", { name: "Employees" });
    expect(within(table).queryByRole("link")).toBeNull();
  });

  it("filters by status, search, branch and sort through the API, and asks for 2 characters", async () => {
    const user = userEvent.setup();
    const { api, calls } = directoryServer();
    render(<EmployeeDirectory api={api} canViewRecords canManage={false} />);
    await screen.findByRole("table", { name: "Employees" });
    await user.click(screen.getByRole("button", { name: "Probation" }));
    // UX-B-012: the search is an inline box with its icon; Enter searches at once.
    const box = screen.getByRole("searchbox", { name: "Search employees" });
    await user.type(box, "m{Enter}");
    expect(screen.getByText("Enter at least 2 characters.")).toBeTruthy();
    await user.type(box, "ee{Enter}");
    // Branch and department sit in the Filter menu (one value each: the API filters by one).
    const filter = await screen.findByRole("button", { name: "Filter" });
    filter.focus();
    await user.keyboard("{Enter}");
    await screen.findByRole("menuitem", { name: /Branch/ });
    await user.keyboard("{ArrowRight}");
    await user.click(await screen.findByRole("menuitemcheckbox", { name: "Pune" }));
    await user.keyboard("{Escape}{Escape}");
    // The applied filter shows as a chip that removes it.
    expect(await screen.findByRole("button", { name: "Remove filter Branch: Pune" })).toBeTruthy();
    // Sort is a menu of its own.
    await user.click(screen.getByRole("button", { name: /^Sort/ }));
    await user.click(await screen.findByRole("menuitemradio", { name: "Employee ID, highest first" }));
    await waitFor(() => {
      const q = new URLSearchParams(calls.filter((c) => c.url === "/employees").at(-1)!.search);
      expect([q.get("status"), q.get("q"), q.get("branchId"), q.get("sort")]).toEqual(["probation", "mee", "b2", "-employeeCode"]);
    });
    expect(screen.getByRole("button", { name: "Probation" }).getAttribute("aria-pressed")).toBe("true");
    await user.click(screen.getByRole("button", { name: "Remove filter Branch: Pune" }));
    await waitFor(() => expect(new URLSearchParams(calls.filter((c) => c.url === "/employees").at(-1)!.search).get("branchId")).toBeNull());
  });

  it("searches as you type, after a pause (UX-B-012)", async () => {
    const user = userEvent.setup();
    const { api, calls } = directoryServer();
    render(<EmployeeDirectory api={api} canViewRecords canManage={false} />);
    await screen.findByRole("table", { name: "Employees" });
    await user.type(screen.getByRole("searchbox", { name: "Search employees" }), "div");
    await waitFor(() => expect(new URLSearchParams(calls.filter((c) => c.url === "/employees").at(-1)!.search).get("q")).toBe("div"));
  });

  it("loads the next page", async () => {
    const user = userEvent.setup();
    const { api } = routedApi((c) => {
      const o = org(c);
      if (o) return o;
      const cursor = new URLSearchParams(c.search).get("cursor");
      return cursor ? [200, { data: [nobody], page: { limit: 2, nextCursor: null } }] : [200, { data: [divya, meena], page: { limit: 2, nextCursor: "n1" } }];
    });
    render(<EmployeeDirectory api={api} canViewRecords canManage={false} />);
    await user.click(await screen.findByRole("button", { name: "Next page" }));
    expect(await screen.findByRole("row", { name: /Ravi Shankar/ })).toBeTruthy();
    // A page at a time (UX-B-009): the first page's rows are gone, and Previous brings them back.
    expect(screen.queryByRole("row", { name: /Divya/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Previous page" }));
    expect(await screen.findByRole("row", { name: /Divya/ })).toBeTruthy();
  });

  it("hides the previous rows and their next page while a new filter loads (CL-S6A-1 #3)", async () => {
    const user = userEvent.setup();
    let release: () => void = () => {};
    const { api } = routedApi(async (c) => {
      const o = org(c);
      if (o) return o;
      if (new URLSearchParams(c.search).get("status") === "exited") {
        await new Promise<void>((r) => (release = r));
        return [200, { data: [], page: { limit: 25, nextCursor: null } }];
      }
      return [200, { data: [divya], page: { limit: 25, nextCursor: "n1" } }];
    });
    render(<EmployeeDirectory api={api} canViewRecords canManage={false} />);
    await screen.findByRole("row", { name: /Divya/ });
    await user.click(screen.getByRole("button", { name: "Exited" }));
    expect(screen.queryByRole("row", { name: /Divya/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Next page" })).toBeNull();
    release();
    expect(await screen.findByText("No one matches")).toBeTruthy();
  });

  it("adds an employee: required fields first, then the server's answer, with its new ID", async () => {
    const user = userEvent.setup();
    let body: unknown;
    const { api } = directoryServer((c) => {
      if (c.method === "POST" && c.url === "/employees") {
        body = c.body;
        return [201, { ...record, id: "e-new", employeeCode: "ATS-000700", displayName: "Anu Joseph" }];
      }
      return undefined;
    });
    render(<EmployeeDirectory api={api} canViewRecords canManage />);
    await user.click(await screen.findByRole("button", { name: "Add employee" }));
    const dialog = screen.getByRole("dialog", { name: "Add employee" });
    // UX-B-015: the export's right drawer, fields grouped under Basics and Job, required ones marked.
    expect(dialog.getAttribute("data-slot")).toBe("sheet-content");
    expect(within(dialog).getByRole("heading", { name: "Basics" })).toBeTruthy();
    expect(within(dialog).getByRole("heading", { name: "Job" })).toBeTruthy();
    expect(within(dialog).getByLabelText("First name").hasAttribute("required")).toBe(true);
    expect(within(dialog).getByLabelText("Middle name").hasAttribute("required")).toBe(false);
    expect(within(dialog).getByLabelText("Branch").hasAttribute("required")).toBe(true);
    await user.click(within(dialog).getByRole("button", { name: "Add employee" }));
    expect(within(dialog).getByText("Enter a first name.")).toBeTruthy();
    expect(within(dialog).getByText("Choose a branch.")).toBeTruthy();
    await user.type(within(dialog).getByLabelText("First name"), "Anu");
    await user.type(within(dialog).getByLabelText("Last name"), "Joseph");
    await user.type(within(dialog).getByLabelText(/Work email/), "anu@acube.example");
    await user.type(within(dialog).getByLabelText("Joining date"), "2026-12-14");
    await user.selectOptions(within(dialog).getByLabelText("Gender"), "female");
    // Closed branches are not offered.
    expect(within(within(dialog).getByLabelText("Branch")).queryByRole("option", { name: "Old office" })).toBeNull();
    await user.selectOptions(within(dialog).getByLabelText("Branch"), "b1");
    await user.selectOptions(within(dialog).getByLabelText("Department"), "d1");
    await user.selectOptions(within(dialog).getByLabelText("Designation"), "g1");
    await user.click(within(dialog).getByRole("button", { name: "Add employee" }));
    expect((await screen.findByRole("status", { name: "Employee added" })).textContent).toMatch(/Anu Joseph added as ATS-000700/);
    expect(body).toEqual({
      firstName: "Anu",
      lastName: "Joseph",
      workEmail: "anu@acube.example",
      gender: "female",
      joiningDate: "2026-12-14",
      status: "probation",
      position: { branchId: "b1", departmentId: "d1", designationId: "g1" },
    });
  });

  it("adds a fixed-term employee with the contract's end, which a fixed term requires (Z-22a)", async () => {
    const user = userEvent.setup();
    let body: unknown;
    const { api } = directoryServer((c) => {
      if (c.method === "POST" && c.url === "/employees") {
        body = c.body;
        return [201, { ...record, id: "e-new", employeeCode: "ATS-000701", displayName: "Kiran Rao" }];
      }
      return undefined;
    });
    render(<EmployeeDirectory api={api} canViewRecords canManage />);
    await user.click(await screen.findByRole("button", { name: "Add employee" }));
    const dialog = screen.getByRole("dialog", { name: "Add employee" });
    const type = within(dialog).getByLabelText("Employment type") as HTMLSelectElement;
    expect(Array.from(type.options).map((o) => o.textContent)).toEqual(["Full-time", "Contract (fixed-term)", "Intern"]);
    expect(within(dialog).queryByLabelText("Contract ends")).toBeNull();
    await user.type(within(dialog).getByLabelText("First name"), "Kiran");
    await user.type(within(dialog).getByLabelText("Last name"), "Rao");
    await user.type(within(dialog).getByLabelText("Joining date"), "2026-12-14");
    await user.selectOptions(type, "fixed_term");
    await user.selectOptions(within(dialog).getByLabelText("Branch"), "b1");
    await user.selectOptions(within(dialog).getByLabelText("Department"), "d1");
    await user.selectOptions(within(dialog).getByLabelText("Designation"), "g1");
    await user.click(within(dialog).getByRole("button", { name: "Add employee" }));
    expect(within(dialog).getByText("Enter the date the contract ends, after the joining date.")).toBeTruthy();
    await user.type(within(dialog).getByLabelText("Contract ends"), "2027-12-13");
    await user.click(within(dialog).getByRole("button", { name: "Add employee" }));
    expect((await screen.findByRole("status", { name: "Employee added" })).textContent).toMatch(/Kiran Rao added as ATS-000701/);
    expect(body).toEqual({
      firstName: "Kiran",
      lastName: "Rao",
      joiningDate: "2026-12-14",
      employmentType: "fixed_term",
      contractEnds: "2027-12-13",
      status: "probation",
      position: { branchId: "b1", departmentId: "d1", designationId: "g1" },
    });
  });

  it("puts the server's field refusal on its field", async () => {
    const user = userEvent.setup();
    const { api } = directoryServer((c) =>
      c.method === "POST" ? [422, { status: 422, errors: [{ pointer: "/position/branchId", code: "inactive" }] }] : undefined,
    );
    render(<EmployeeDirectory api={api} canViewRecords canManage />);
    await user.click(await screen.findByRole("button", { name: "Add employee" }));
    const dialog = screen.getByRole("dialog", { name: "Add employee" });
    await user.type(within(dialog).getByLabelText("First name"), "A");
    await user.type(within(dialog).getByLabelText("Last name"), "B");
    await user.type(within(dialog).getByLabelText("Joining date"), "2026-12-14");
    await user.selectOptions(within(dialog).getByLabelText("Branch"), "b1");
    await user.selectOptions(within(dialog).getByLabelText("Department"), "d1");
    await user.selectOptions(within(dialog).getByLabelText("Designation"), "g1");
    await user.click(within(dialog).getByRole("button", { name: "Add employee" }));
    expect(await within(dialog).findByText("This branch is closed. Choose an active branch.")).toBeTruthy();
  });

  it("opens Add employee straight away when the top bar's quick action asked for it, only for a manager", async () => {
    const { api } = directoryServer(() => undefined);
    const { unmount } = render(<EmployeeDirectory api={api} canViewRecords canManage startAdding />);
    expect(await screen.findByRole("dialog", { name: "Add employee" })).toBeTruthy();
    unmount();
    render(<EmployeeDirectory api={api} canViewRecords canManage={false} startAdding />);
    await screen.findByRole("table");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens Add employee when the top bar asks on this page, only for a manager", async () => {
    const { api } = directoryServer(() => undefined);
    const ask = () => act(() => void window.dispatchEvent(new CustomEvent("acube:quick-action", { detail: "add-employee" })));
    const { unmount } = render(<EmployeeDirectory api={api} canViewRecords canManage={false} />);
    await screen.findByRole("table");
    ask();
    expect(screen.queryByRole("dialog")).toBeNull();
    unmount();
    render(<EmployeeDirectory api={api} canViewRecords canManage />);
    await screen.findByRole("table");
    ask();
    expect(await screen.findByRole("dialog", { name: "Add employee" })).toBeTruthy();
  });
  it("says so when the directory can't be seen", async () => {
    const { api } = directoryServer((c) => (c.url === "/employees" ? [403, { status: 403, code: "forbidden" }] : undefined));
    render(<EmployeeDirectory api={api} canViewRecords canManage={false} />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/permission/);
  });
});

function profileServer(on?: (c: Call) => Reply | undefined) {
  return routedApi((c) => {
    const special = on?.(c) ?? org(c);
    if (special) return special;
    if (c.method === "GET" && c.url === "/employees/e-d") return [200, record, { etag: '"v1"' }];
    if (c.method === "GET" && c.url === "/employees/e-d/positions") return [200, { data: positions }];
    // D-80 (1)-(3): the profile's status, read for every record.
    if (c.method === "GET" && c.url === "/employees/e-d/profile-status") return [200, { online: false, verified: null, cleared: null, strength: { items: [{ key: "personal_email", done: true }, { key: "family", done: false }], done: 1, total: 2 }, canVerify: false }];
    if (c.method === "GET" && c.url === "/employees") return [200, { data: [divya, meena], page: { limit: 100, nextCursor: null } }];
    return [500];
  });
}

describe("EmployeeProfile", () => {
  it("shows who the person is, their contact details, manager and dates", async () => {
    const { api } = profileServer();
    const { container } = render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} />);
    // The name is the page's h1, in the hero (UX-B-016).
    expect(await screen.findByRole("heading", { level: 1, name: "Divya N" })).toBeTruthy();
    const facts = screen.getByRole("list", { name: "Key facts" });
    expect(facts.textContent).toMatch(/divya@acube.example/);
    expect(facts.textContent).toMatch(/\+91 98401 23456/);
    expect(facts.textContent).toMatch(/Karthik Raman/);
    expect(facts.textContent).toMatch(/ATS-000418/);
    expect(facts.textContent).toMatch(/12 Jul 2021/);
    expect(screen.queryByRole("button", { name: "Edit profile" })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("lists positions newest first, marking the scheduled one", async () => {
    const user = userEvent.setup();
    const { api } = profileServer();
    render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} />);
    await user.click(await screen.findByRole("tab", { name: "Employment" }));
    const table = await screen.findByRole("table", { name: "Position history" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows[0]!.textContent).toMatch(/Pune/);
    expect(rows[0]!.textContent).toMatch(/Scheduled/);
    expect(rows[1]!.textContent).toMatch(/Chennai head office/);
  });

  it("edits details with the record's version, sending only what changed; null clears", async () => {
    const user = userEvent.setup();
    let sent: { body?: unknown; ifMatch?: string | null } = {};
    const { api } = profileServer((c) => {
      if (c.method === "PATCH") {
        sent = { body: c.body, ifMatch: c.headers.get("if-match") };
        return [200, { ...record, preferredName: null, displayName: "Divya Natarajan", mobilePhone: "+91 90000 00000" }, { etag: '"v2"' }];
      }
      return undefined;
    });
    render(<EmployeeProfile api={api} employeeId="e-d" canManage />);
    await user.click(await screen.findByRole("button", { name: "Edit profile" }));
    const dialog = screen.getByRole("dialog", { name: "Edit profile" });
    // UX-B-015: Edit profile opens in the same right drawer, under Basics, Job and Contact.
    expect(dialog.getAttribute("data-slot")).toBe("sheet-content");
    expect(within(dialog).getByRole("heading", { name: "Contact" })).toBeTruthy();
    await user.clear(within(dialog).getByLabelText(/Preferred name/));
    await user.clear(within(dialog).getByLabelText(/Mobile/));
    await user.type(within(dialog).getByLabelText(/Mobile/), "+91 90000 00000");
    expect((within(dialog).getByLabelText("Gender") as HTMLSelectElement).value).toBe("female");
    await user.selectOptions(within(dialog).getByLabelText("Gender"), "");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Divya Natarajan" })).toBeTruthy();
    expect(sent).toEqual({ body: { preferredName: null, mobilePhone: "+91 90000 00000", gender: null }, ifMatch: '"v1"' });
  });

  it("makes a fixed-term employee permanent: the contract's end is cleared with the type (Z-22a)", async () => {
    const user = userEvent.setup();
    let sent: unknown;
    const fixed = { ...record, employmentType: "fixed_term", contractEnds: "2027-07-11" };
    const { api } = profileServer((c) => {
      if (c.url === "/employees/e-d" && c.method === "GET") return [200, fixed, { etag: '"v1"' }];
      if (c.method === "PATCH") {
        sent = c.body;
        return [200, record, { etag: '"v2"' }];
      }
      return undefined;
    });
    render(<EmployeeProfile api={api} employeeId="e-d" canManage />);
    await user.click(await screen.findByRole("button", { name: "Edit profile" }));
    const dialog = screen.getByRole("dialog", { name: "Edit profile" });
    expect((within(dialog).getByLabelText("Contract ends") as HTMLInputElement).value).toBe("2027-07-11");
    await user.selectOptions(within(dialog).getByLabelText("Employment type"), "full_time");
    expect(within(dialog).queryByLabelText("Contract ends")).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent).toEqual({ employmentType: "full_time", contractEnds: null }));
  });

  it("shows the contact details and edits them, sending only what changed (IMP-143)", async () => {
    const user = userEvent.setup();
    const contact = {
      mobilePhone: "+91 98401 23456",
      personalEmail: null,
      currentAddress: "12 Test Street",
      currentCity: "Chennai",
      currentPin: "600001",
      permanentAddress: null,
      permanentCity: null,
      permanentPin: null,
      emergencyContactName: "Ravi N",
      emergencyContactRelation: "Brother",
      emergencyContactPhone: "+91 90000 00002",
    };
    let sent: unknown;
    const { api } = profileServer((c) => {
      if (c.method === "GET" && c.url === "/employees/e-d") return [200, { ...record, contact }, { etag: '"v1"' }];
      if (c.method === "PATCH") return (sent = c.body), [200, { ...record, contact: { ...contact, permanentAddress: "4 Sample Road", permanentPin: "625001" } }, { etag: '"v2"' }];
      return undefined;
    });
    render(<EmployeeProfile api={api} employeeId="e-d" canManage />);
    // The contact list is on the Personal tab (UX-B-018).
    await user.click(await screen.findByRole("tab", { name: "Personal" }));
    const card = await screen.findByRole("region", { name: "Contact details" });
    expect(within(card).getByText(/12 Test Street/)).toBeTruthy();
    expect(within(card).getByText(/Ravi N/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Edit profile" }));
    const dialog = screen.getByRole("dialog", { name: "Edit profile" });
    await user.type(within(dialog).getByLabelText("Permanent address"), "4 Sample Road");
    await user.type(within(dialog).getByLabelText("Permanent PIN code"), "0625");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByText("Enter the six-digit PIN code.")).toBeTruthy();
    await user.clear(within(dialog).getByLabelText("Permanent PIN code"));
    await user.type(within(dialog).getByLabelText("Permanent PIN code"), "625001");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await screen.findByText("Details saved.");
    expect(sent).toEqual({ permanentAddress: "4 Sample Road", permanentPin: "625001" });
    expect(within(screen.getByRole("region", { name: "Contact details" })).getByText(/4 Sample Road/)).toBeTruthy();
  });

  it("after an edit, a position change shows the reloaded record, not the edited copy (CL-S6A-1 #1)", async () => {    const user = userEvent.setup();
    let moved = false;
    const { api } = profileServer((c) => {
      if (c.method === "PATCH") return [200, { ...record, mobilePhone: "+91 90000 00000" }, { etag: '"v2"' }];
      if (c.method === "POST") {
        moved = true;
        return [201, positions[0]];
      }
      if (c.method === "GET" && c.url === "/employees/e-d" && moved)
        return [200, { ...record, mobilePhone: "+91 90000 00000", position: { branch: pune, department: eng, designation: se, reportingManager: karthik } }, { etag: '"v3"' }];
      return undefined;
    });
    render(<EmployeeProfile api={api} employeeId="e-d" canManage />);
    await user.click(await screen.findByRole("button", { name: "Edit profile" }));
    let dialog = screen.getByRole("dialog", { name: "Edit profile" });
    await user.clear(within(dialog).getByLabelText(/Mobile/));
    await user.type(within(dialog).getByLabelText(/Mobile/), "+91 90000 00000");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await screen.findByText("Details saved.");
    await user.click(screen.getByRole("tab", { name: "Employment" }));
    await user.click(await screen.findByRole("button", { name: "Change position" }));
    dialog = screen.getByRole("dialog", { name: "Change position" });
    await user.type(within(dialog).getByLabelText("Starts on"), "2026-12-01");
    await user.click(within(dialog).getByRole("button", { name: "Change position" }));
    expect(await screen.findByText(/Senior Engineer/, { selector: "p" })).toBeTruthy();
    expect(await screen.findByText(`Engineering · Pune`)).toBeTruthy();
  });

  it("tells a stale edit to reload", async () => {
    const user = userEvent.setup();
    const { api } = profileServer((c) => (c.method === "PATCH" ? [412, { status: 412, code: "stale" }] : undefined));
    render(<EmployeeProfile api={api} employeeId="e-d" canManage />);
    await user.click(await screen.findByRole("button", { name: "Edit profile" }));
    const dialog = screen.getByRole("dialog", { name: "Edit profile" });
    await user.type(within(dialog).getByLabelText("First name"), "x");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect((await within(dialog).findByRole("alert")).textContent).toMatch(/changed since you opened it/);
  });

  it("changes position from a date and shows the refusal on its field", async () => {
    const user = userEvent.setup();
    let posted: unknown;
    let refuse = true;
    const { api } = profileServer((c) => {
      if (c.method === "POST" && c.url === "/employees/e-d/positions") {
        posted = c.body;
        if (refuse) return [422, { status: 422, errors: [{ pointer: "/effectiveFrom", code: "not_after_current" }] }];
        return [201, positions[0]];
      }
      return undefined;
    });
    render(<EmployeeProfile api={api} employeeId="e-d" canManage />);
    await user.click(await screen.findByRole("tab", { name: "Employment" }));
    await user.click(await screen.findByRole("button", { name: "Change position" }));
    const dialog = screen.getByRole("dialog", { name: "Change position" });
    // Today's position is offered as the starting point.
    expect((within(dialog).getByLabelText("Branch") as HTMLSelectElement).value).toBe("b1");
    await user.type(within(dialog).getByLabelText("Starts on"), "2021-01-01");
    await user.selectOptions(within(dialog).getByLabelText("Branch"), "b2");
    await user.selectOptions(within(dialog).getByLabelText(/Reports to/), "e-m");
    await user.click(within(dialog).getByRole("button", { name: "Change position" }));
    expect(await within(dialog).findByText("The new position must start after the current one.")).toBeTruthy();
    refuse = false;
    await user.clear(within(dialog).getByLabelText("Starts on"));
    await user.type(within(dialog).getByLabelText("Starts on"), "2027-01-01");
    await user.click(within(dialog).getByRole("button", { name: "Change position" }));
    expect((await screen.findByRole("status", { name: "Position changed" })).textContent).toMatch(/New position from 1 Jan 2027/);
    expect(posted).toEqual({ effectiveFrom: "2027-01-01", branchId: "b2", departmentId: "d1", designationId: "g1", reportingManagerId: "e-m" });
  });

  it("finds a manager anywhere in the directory by name (KL-81)", async () => {
    const user = userEvent.setup();
    let posted: unknown;
    const searches: string[] = [];
    const zara = { ...meena, id: "e-z", displayName: "Zara Q", employeeCode: "ATS-000950" };
    const { api } = profileServer((c) => {
      if (c.method === "GET" && c.url === "/employees") {
        const q = new URLSearchParams(c.search).get("q");
        if (q) {
          searches.push(q);
          return [200, { data: q.toLowerCase().startsWith("zar") ? [zara] : [], page: { limit: 20, nextCursor: null } }];
        }
      }
      if (c.method === "POST" && c.url === "/employees/e-d/positions") {
        posted = c.body;
        return [201, positions[0]];
      }
      return undefined;
    });
    render(<EmployeeProfile api={api} employeeId="e-d" canManage />);
    await user.click(await screen.findByRole("tab", { name: "Employment" }));
    await user.click(await screen.findByRole("button", { name: "Change position" }));
    const dialog = screen.getByRole("dialog", { name: "Change position" });
    expect(within(dialog).queryByText(/first 100/)).toBeNull();
    await user.type(within(dialog).getByLabelText("Find a manager"), "Z");
    await new Promise((r) => setTimeout(r, 400));
    expect(searches).toEqual([]); // one letter is below the API's minimum
    await user.type(within(dialog).getByLabelText("Find a manager"), "ara");
    const select = within(dialog).getByLabelText(/Reports to/) as HTMLSelectElement;
    await waitFor(() => expect(within(select).getByRole("option", { name: "Zara Q · ATS-000950" })).toBeTruthy());
    expect(searches.at(-1)).toBe("Zara");
    await user.selectOptions(select, "e-z");
    await user.type(within(dialog).getByLabelText("Starts on"), "2027-01-01");
    await user.click(within(dialog).getByRole("button", { name: "Change position" }));
    await screen.findByRole("status", { name: "Position changed" });
    expect(posted).toMatchObject({ reportingManagerId: "e-z" });
  });

  it("shows not found for a record outside the caller's scope", async () => {
    const { api } = profileServer((c) => (c.url === "/employees/e-d" ? [404, { status: 404 }] : undefined));
    render(<EmployeeProfile api={api} employeeId="e-d" canManage />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/not found|no longer exists|can't be found/i);
  });

  it("invites a person without a sign-in account and says where the email went", async () => {
    const user = userEvent.setup();
    let invited = 0;
    const { api } = profileServer((c) => {
      if (c.url === "/employees/e-d" && c.method === "GET") return [200, { ...record, hasSignIn: false, signInStatus: "none" }, { etag: '"v1"' }];
      if (c.method === "POST" && c.url === "/employees/e-d/invitation") {
        invited++;
        return [202, { userId: "u1", email: "divya@acube.example", expiresAt: "2026-12-18T10:00:00Z" }];
      }
      return undefined;
    });
    render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} canInvite />);
    await user.click(await screen.findByRole("button", { name: "Send invitation" }));
    expect((await screen.findByRole("status", { name: "Invitation sent" })).textContent).toMatch(/Invitation sent to divya@acube.example\. The link works until 18 Dec 2026/);
    expect(invited).toBe(1);
  });

  it("after an edit, an invitation shows the reloaded record (resend offered)", async () => {
    const user = userEvent.setup();
    let invited = false;
    const { api } = profileServer((c) => {
      if (c.url === "/employees/e-d" && c.method === "GET") return [200, { ...record, hasSignIn: invited, signInStatus: invited ? "invited" : "none" }, { etag: '"v9"' }];
      if (c.method === "PATCH") return [200, { ...record, hasSignIn: false, signInStatus: "none", mobilePhone: "+91 90000 00000" }, { etag: '"v2"' }];
      if (c.method === "POST") {
        invited = true;
        return [202, { userId: "u1", email: "divya@acube.example", expiresAt: "2026-12-18T10:00:00Z" }];
      }
      return undefined;
    });
    render(<EmployeeProfile api={api} employeeId="e-d" canManage canInvite />);
    await user.click(await screen.findByRole("button", { name: "Edit profile" }));
    const dialog = screen.getByRole("dialog", { name: "Edit profile" });
    await user.clear(within(dialog).getByLabelText(/Mobile/));
    await user.type(within(dialog).getByLabelText(/Mobile/), "+91 90000 00000");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await user.click(await screen.findByRole("button", { name: "Send invitation" }));
    expect(await screen.findByRole("button", { name: "Resend invitation" })).toBeTruthy();
  });

  it.each([
    ["none", "No sign-in yet", "Send invitation"],
    ["invited", "Invitation sent, not accepted yet", "Resend invitation"],
    ["active", "Signs in", null],
    ["disabled", "Sign-in disabled", null],
  ] as const)("shows a %s account and offers an invitation only before acceptance (KL-84)", async (status, text, button) => {
    const { api } = profileServer((c) => {
      if (c.url === "/employees/e-d" && c.method === "GET") return [200, { ...record, hasSignIn: status !== "none", signInStatus: status }, { etag: '"v1"' }];
      return undefined;
    });
    render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} canInvite />);
    expect(await screen.findByText(text)).toBeTruthy();
    const offered = screen.queryAllByRole("button", { name: /invitation$/ }).map((b) => b.textContent);
    expect(offered).toEqual(button ? [button] : []);
  });

  it("explains a refused invitation by its reason", async () => {
    const user = userEvent.setup();
    const { api } = profileServer((c) => {
      if (c.url === "/employees/e-d" && c.method === "GET") return [200, { ...record, hasSignIn: false, signInStatus: "none" }, { etag: '"v1"' }];
      if (c.method === "POST") return [409, { status: 409, code: "no_work_email" }];
      return undefined;
    });
    render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} canInvite />);
    await user.click(await screen.findByRole("button", { name: "Send invitation" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Add a work email/);
  });

  // D-05 (Z-07): branch HR may send a first invitation, so a refusal no longer points at all-branch grants.
  it("explains a refused first invitation without asking for all-branch access", async () => {
    const user = userEvent.setup();
    const { api } = profileServer((c) => {
      if (c.url === "/employees/e-d" && c.method === "GET") return [200, { ...record, hasSignIn: false, signInStatus: "none" }, { etag: '"v1"' }];
      if (c.method === "POST") return [409, { status: 409, code: "invitation_refused" }];
      return undefined;
    });
    render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} canInvite />);
    await user.click(await screen.findByRole("button", { name: "Send invitation" }));
    const alert = (await screen.findByRole("alert")).textContent ?? "";
    expect(alert).toMatch(/work email may already belong to another account/);
    expect(alert).not.toMatch(/all branches/);
  });

  it("shows accounts masked, primary first, and adds one after the number is confirmed", async () => {
    const user = userEvent.setup();
    let posted: unknown;
    const accounts = [
      { id: "a1", accountHolderName: "Divya Natarajan", accountNumberLast4: "6789", ifsc: "HDFC0001234", isPrimary: true, verifiedAt: null },
      { id: "a2", accountHolderName: "Divya Natarajan", accountNumberLast4: "5544", ifsc: "SBIN0000001", isPrimary: false, verifiedAt: null },
    ];
    const { api } = profileServer((c) => {
      if (c.url === "/employees/e-d/bank-accounts" && c.method === "GET") return [200, { data: accounts }];
      if (c.url === "/employees/e-d/bank-accounts" && c.method === "POST") {
        posted = c.body;
        return [201, { id: "a3", accountHolderName: "Divya N", accountNumberLast4: "4321", ifsc: "ICIC0000001", isPrimary: false, verifiedAt: null }];
      }
      return undefined;
    });
    const { container } = render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} canViewBank canManageBank />);
    await user.click(await screen.findByRole("tab", { name: "Bank & IDs" }));
    const table = await screen.findByRole("table", { name: "Bank accounts" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows[0]!.textContent).toMatch(/•••• 6789/);
    expect(rows[0]!.textContent).toMatch(/Primary/);
    expect(table.textContent).not.toMatch(/0001234567/);
    expect(await axeViolations(container)).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Add bank account" }));
    const dialog = screen.getByRole("dialog", { name: "Add bank account" });
    expect((within(dialog).getByLabelText("Account holder") as HTMLInputElement).value).toBe("Divya N");
    await user.type(within(dialog).getByLabelText("Account number"), "000987654321");
    await user.type(within(dialog).getByLabelText("Confirm account number"), "000987654320");
    await user.type(within(dialog).getByLabelText("IFSC"), "icic0000001");
    await user.click(within(dialog).getByRole("button", { name: "Add account" }));
    expect(within(dialog).getByText("The account numbers don't match.")).toBeTruthy();
    expect(posted).toBeUndefined();
    await user.clear(within(dialog).getByLabelText("Confirm account number"));
    await user.type(within(dialog).getByLabelText("Confirm account number"), "000987654321");
    await user.click(within(dialog).getByRole("button", { name: "Add account" }));
    expect((await screen.findByRole("status", { name: "Bank accounts updated" })).textContent).toMatch(/Account ending 4321 added/);
    expect(posted).toEqual({ accountHolderName: "Divya N", accountNumber: "000987654321", ifsc: "ICIC0000001", isPrimary: false });
  });

  it("makes an account primary, marks one verified and closes one with a reason (IMP-220, KL-83)", async () => {
    const user = userEvent.setup();
    const calls: { url: string; body: unknown }[] = [];
    type Acct = { id: string; accountHolderName: string; accountNumberLast4: string; ifsc: string; isPrimary: boolean; verifiedAt: string | null; closedAt: string | null; closeReason: string | null };
    let accounts: Acct[] = [
      { id: "a1", accountHolderName: "Divya Natarajan", accountNumberLast4: "6789", ifsc: "HDFC0001234", isPrimary: true, verifiedAt: null, closedAt: null, closeReason: null },
      { id: "a2", accountHolderName: "Divya Natarajan", accountNumberLast4: "5544", ifsc: "SBIN0000001", isPrimary: false, verifiedAt: null, closedAt: null, closeReason: null },
      { id: "a0", accountHolderName: "Divya Natarajan", accountNumberLast4: "1111", ifsc: "SBIN0000001", isPrimary: false, verifiedAt: null, closedAt: "2026-11-02T05:00:00Z", closeReason: "Wrong IFSC" },
    ];
    const { api } = profileServer((c) => {
      if (c.url === "/employees/e-d/bank-accounts" && c.method === "GET") return [200, { data: accounts }];
      if (c.method === "POST" && c.url.startsWith("/employees/e-d/bank-accounts/")) {
        calls.push({ url: c.url, body: c.body });
        if (c.url.endsWith("/a2/primary")) accounts = accounts.map((a) => ({ ...a, isPrimary: a.id === "a2" }));
        if (c.url.endsWith("/a1/verify")) accounts = accounts.map((a) => (a.id === "a1" ? { ...a, verifiedAt: "2026-12-19T05:00:00Z" } : a));
        if (c.url.endsWith("/a1/close")) return [409, { status: 409, code: "primary_account" }];
        return [204];
      }
      return undefined;
    });
    const { container } = render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} canViewBank canManageBank />);
    await user.click(await screen.findByRole("tab", { name: "Bank & IDs" }));
    const table = await screen.findByRole("table", { name: "Bank accounts" });
    const closed = within(table).getByRole("row", { name: /1111/ });
    expect(closed.textContent).toMatch(/Closed/);
    expect(closed.textContent).toMatch(/Wrong IFSC/);
    expect(within(closed).queryByRole("button")).toBeNull();
    expect(within(table).queryByRole("button", { name: "Close account ending 6789" })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(within(table).getByRole("button", { name: "Make primary: account ending 5544" }));
    let dialog = screen.getByRole("dialog", { name: "Make account ending 5544 primary?" });
    await user.click(within(dialog).getByRole("button", { name: "Make primary" }));
    expect(await screen.findByText("Account ending 5544 is now the primary account. Salary is paid to it from the next payroll run.")).toBeTruthy();
    await waitFor(() => expect(within(screen.getByRole("table", { name: "Bank accounts" })).getByRole("row", { name: /5544/ }).textContent).toMatch(/Primary/));

    await user.click(screen.getByRole("button", { name: "Mark verified: account ending 6789" }));
    dialog = screen.getByRole("dialog", { name: "Mark account ending 6789 verified?" });
    await user.click(within(dialog).getByRole("button", { name: "Mark verified" }));
    expect(await screen.findByText("Account ending 6789 marked verified.")).toBeTruthy();

    await user.click(await screen.findByRole("button", { name: "Close account ending 6789" }));
    dialog = screen.getByRole("dialog", { name: "Close account ending 6789?" });
    await user.click(within(dialog).getByRole("button", { name: "Close account" }));
    expect(within(dialog).getByText("Say why the account is closed.")).toBeTruthy();
    await user.type(within(dialog).getByLabelText("Reason"), "Account closed at the bank");
    await user.click(within(dialog).getByRole("button", { name: "Close account" }));
    expect((await within(dialog).findByRole("alert")).textContent).toBe("Make another account primary before closing this one.");
    expect(calls.map((c) => c.url)).toEqual(["/employees/e-d/bank-accounts/a2/primary", "/employees/e-d/bank-accounts/a1/verify", "/employees/e-d/bank-accounts/a1/close"]);
    expect(calls[2]!.body).toEqual({ reason: "Account closed at the bank" });
  });

  it("explains that HR can't change bank accounts on their own record", async () => {
    const user = userEvent.setup();
    const { api } = profileServer((c) => {
      if (c.url === "/employees/e-d/bank-accounts" && c.method === "GET")
        return [200, { data: [{ id: "a2", accountHolderName: "D", accountNumberLast4: "5544", ifsc: "SBIN0000001", isPrimary: false, verifiedAt: null, closedAt: null, closeReason: null }] }];
      if (c.method === "POST") return [403, { status: 403, code: "own_record" }];
      return undefined;
    });
    render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} canViewBank canManageBank />);
    await user.click(await screen.findByRole("tab", { name: "Bank & IDs" }));
    await user.click(await screen.findByRole("button", { name: "Mark verified: account ending 5544" }));
    const dialog = screen.getByRole("dialog", { name: "Mark account ending 5544 verified?" });
    await user.click(within(dialog).getByRole("button", { name: "Mark verified" }));
    expect((await within(dialog).findByRole("alert")).textContent).toBe("You can't change bank accounts on your own record. Ask for the change from My profile.");
  });

  it("offers the first account as primary, and hides bank accounts without the permission", async () => {
    const user = userEvent.setup();
    const { api } = profileServer((c) => (c.url === "/employees/e-d/bank-accounts" ? [200, { data: [] }] : undefined));
    const { unmount } = render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} canViewBank canManageBank />);
    await user.click(await screen.findByRole("tab", { name: "Bank & IDs" }));
    await user.click(await screen.findByRole("button", { name: "Add bank account" }));
    expect((screen.getByLabelText(/Primary account/) as HTMLInputElement).checked).toBe(true);
    unmount();
    render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} />);
    await screen.findByRole("tab", { name: "Overview" });
    expect(screen.queryByRole("tab", { name: "Bank & IDs" })).toBeNull();
  });

  it("shows the PAN masked, reveals it for a reason, and edits it after checking the format", async () => {
    const user = userEvent.setup();
    let revealed: unknown;
    let put: unknown;
    const { api } = profileServer((c) => {
      if (c.url === "/employees/e-d/bank-accounts") return [200, { data: [] }];
      if (c.url === "/employees/e-d/pan" && c.method === "GET") return [200, { status: "operative", masked: "•••••3412K", updatedAt: "2026-12-14T09:00:00Z" }];
      if (c.url === "/employees/e-d/pan/reveal") {
        revealed = c.body;
        return [200, { pan: "ABCPN3412K" }];
      }
      if (c.url === "/employees/e-d/pan" && c.method === "PUT") {
        put = c.body;
        return [200, { status: "inoperative", masked: "•••••9876L", updatedAt: "2026-12-14T10:00:00Z" }];
      }
      return undefined;
    });
    const { container } = render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} canViewBank canManageBank />);
    await user.click(await screen.findByRole("tab", { name: "Bank & IDs" }));
    const card = await screen.findByRole("region", { name: "Statutory IDs" });
    expect((await within(card).findByText("•••••3412K")).tagName).toBe("SPAN");
    expect(card.textContent).not.toMatch(/ABCPN3412K/);
    expect(await axeViolations(container)).toEqual([]);

    await user.click(within(card).getByRole("button", { name: "Reveal PAN" }));
    const reveal = screen.getByRole("dialog", { name: "Reveal PAN" });
    await user.click(within(reveal).getByRole("button", { name: "Reveal" }));
    expect(within(reveal).getByText("Choose a reason.")).toBeTruthy();
    expect(revealed).toBeUndefined();
    await user.selectOptions(within(reveal).getByLabelText("Reason"), "Statutory filing");
    await user.type(within(reveal).getByLabelText(/Note/), "Form 24Q correction");
    await user.click(within(reveal).getByRole("button", { name: "Reveal" }));
    expect(await within(card).findByText("ABCPN3412K")).toBeTruthy();
    expect(revealed).toEqual({ reason: "Statutory filing · Form 24Q correction" });
    expect(within(card).queryByRole("button", { name: "Reveal PAN" })).toBeNull();

    await user.click(within(card).getByRole("button", { name: "Edit PAN" }));
    const edit = screen.getByRole("dialog", { name: "Edit PAN" });
    await user.type(within(edit).getByLabelText("PAN"), "ABCDE1234F");
    await user.click(within(edit).getByRole("button", { name: "Save" }));
    expect(within(edit).getByText(/an individual's PAN/)).toBeTruthy();
    expect(put).toBeUndefined();
    await user.clear(within(edit).getByLabelText("PAN"));
    await user.type(within(edit).getByLabelText("PAN"), "xyzpq9876l");
    await user.click(within(edit).getByLabelText(/inoperative/));
    await user.click(within(edit).getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("status", { name: "Statutory IDs saved" })).textContent).toMatch(/PAN saved/);
    expect(put).toEqual({ pan: "XYZPQ9876L", inoperative: true });
    expect(await within(card).findByText("•••••9876L")).toBeTruthy();
    expect(card.textContent).toMatch(/Inoperative/);
    expect(card.textContent).not.toMatch(/ABCPN3412K/);
  });

  it("says when no PAN is on file, and offers neither reveal nor edit to a viewer", async () => {
    const user = userEvent.setup();
    const { api } = profileServer((c) => {
      if (c.url === "/employees/e-d/bank-accounts") return [200, { data: [] }];
      if (c.url === "/employees/e-d/pan") return [200, { status: "none", masked: null, updatedAt: null }];
      return undefined;
    });
    render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} canViewBank />);
    await user.click(await screen.findByRole("tab", { name: "Bank & IDs" }));
    const card = await screen.findByRole("region", { name: "Statutory IDs" });
    expect(await within(card).findByText("Not on file")).toBeTruthy();
    expect(card.textContent).toMatch(/higher rate/);
    expect(within(card).queryByRole("button", { name: "Reveal PAN" })).toBeNull();
    expect(within(card).queryByRole("button", { name: "Edit PAN" })).toBeNull();
  });

  it("records the professional-tax exemption class, and shows it to a viewer without an edit button (IMP-099)", async () => {
    const user = userEvent.setup();
    let put: unknown;
    const { api } = profileServer((c) => {
      if (c.url === "/employees/e-d/bank-accounts") return [200, { data: [] }];
      if (c.url === "/employees/e-d/pan") return [200, { status: "none", masked: null, updatedAt: null }];
      if (c.url === "/employees/e-d/pt-exemption" && c.method === "GET") return [200, { class: null, updatedAt: null }];
      if (c.url === "/employees/e-d/pt-exemption" && c.method === "PUT") {
        put = c.body;
        return [200, { class: "disability", updatedAt: "2026-12-14T10:00:00Z" }];
      }
      return undefined;
    });
    const { container, unmount } = render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} canViewBank canManageBank />);
    await user.click(await screen.findByRole("tab", { name: "Bank & IDs" }));
    const card = await screen.findByRole("region", { name: "Statutory IDs" });
    expect(await within(card).findByText("None recorded")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(within(card).getByRole("button", { name: "Edit professional-tax exemption" }));
    const dialog = screen.getByRole("dialog", { name: "Professional-tax exemption" });
    expect(dialog.textContent).toMatch(/certificate/);
    expect(dialog.textContent).toMatch(/65 or over/);
    await user.selectOptions(within(dialog).getByLabelText("Exemption"), "disability");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("status", { name: "Statutory IDs saved" })).textContent).toMatch(/Exemption saved/);
    expect(put).toEqual({ class: "disability" });
    expect(await within(card).findByText("Benchmark disability (40% or more)")).toBeTruthy();
    unmount();

    const viewer = profileServer((c) => {
      if (c.url === "/employees/e-d/bank-accounts") return [200, { data: [] }];
      if (c.url === "/employees/e-d/pan") return [200, { status: "none", masked: null, updatedAt: null }];
      if (c.url === "/employees/e-d/pt-exemption") return [200, { class: "armed_forces", updatedAt: null }];
      return undefined;
    });
    render(<EmployeeProfile api={viewer.api} employeeId="e-d" canManage={false} canViewBank />);
    await user.click(await screen.findByRole("tab", { name: "Bank & IDs" }));
    const read = await screen.findByRole("region", { name: "Statutory IDs" });
    expect(await within(read).findByText("Armed forces")).toBeTruthy();
    expect(within(read).queryByRole("button", { name: "Edit professional-tax exemption" })).toBeNull();
  });

  it("records the UAN and ESI insurance number, checks their format, and shows them to a viewer without an edit button (IMP-178)", async () => {
    const user = userEvent.setup();
    let put: unknown;
    const { api, calls } = profileServer((c) => {
      if (c.url === "/employees/e-d/bank-accounts") return [200, { data: [] }];
      if (c.url === "/employees/e-d/pan") return [200, { status: "none", masked: null, updatedAt: null }];
      if (c.url === "/employees/e-d/statutory-numbers" && c.method === "GET") return [200, { uan: null, esiIpNumber: null, epsMember: true, epsExclusion: null, epfFirstJoinedOn: null, updatedAt: null }];
      if (c.url === "/employees/e-d/statutory-numbers" && c.method === "PUT") {
        put = c.body;
        return [200, { uan: "100100100101", esiIpNumber: "3100000003", epsMember: true, epsExclusion: null, epfFirstJoinedOn: null, updatedAt: "2026-12-17T10:00:00Z" }];
      }
      return undefined;
    });
    const { container, unmount } = render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} canViewBank canManageBank />);
    await user.click(await screen.findByRole("tab", { name: "Bank & IDs" }));
    const card = await screen.findByRole("region", { name: "Statutory IDs" });
    expect(await within(card).findByText("No UAN recorded")).toBeTruthy();
    expect(within(card).getByText("No ESI number recorded")).toBeTruthy();
    expect(within(card).getByText("In EPS")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(within(card).getByRole("button", { name: "Edit UAN, ESI number and pension scheme" }));
    const dialog = screen.getByRole("dialog", { name: "UAN, ESI number and pension scheme" });
    expect(dialog.textContent).toMatch(/not checked with EPFO or ESIC/);
    await user.type(within(dialog).getByLabelText(/UAN/), "10010010010");
    await user.type(within(dialog).getByLabelText(/ESI insurance number/), "31000000");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByText("A UAN is 12 digits.")).toBeTruthy();
    expect(within(dialog).getByText("An ESI insurance number is 10 digits.")).toBeTruthy();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
    await user.clear(within(dialog).getByLabelText(/UAN/));
    await user.type(within(dialog).getByLabelText(/UAN/), "1001 0010 0101");
    await user.clear(within(dialog).getByLabelText(/ESI insurance number/));
    await user.type(within(dialog).getByLabelText(/ESI insurance number/), "3100000003");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("status", { name: "Statutory IDs saved" })).textContent).toMatch(/UAN, ESI number and pension scheme saved/);
    expect(put).toEqual({
      uan: "100100100101",
      esiIpNumber: "3100000003",
      epsMember: true,
      epsExclusion: null,
      epfFirstJoinedOn: null,
      pfHigherWages: "none",
      epsHigherPension: false,
      epsDeferred: false,
    });
    expect(await within(card).findByText("100100100101")).toBeTruthy();
    expect(within(card).getByText("3100000003")).toBeTruthy();
    unmount();

    const viewer = profileServer((c) => {
      if (c.url === "/employees/e-d/bank-accounts") return [200, { data: [] }];
      if (c.url === "/employees/e-d/pan") return [200, { status: "none", masked: null, updatedAt: null }];
      if (c.url === "/employees/e-d/statutory-numbers") return [200, { uan: "100100100101", esiIpNumber: null, epsMember: true, epsExclusion: null, epfFirstJoinedOn: null, updatedAt: null }];
      return undefined;
    });
    render(<EmployeeProfile api={viewer.api} employeeId="e-d" canManage={false} canViewBank />);
    await user.click(await screen.findByRole("tab", { name: "Bank & IDs" }));
    const read = await screen.findByRole("region", { name: "Statutory IDs" });
    expect(await within(read).findByText("100100100101")).toBeTruthy();
    expect(within(read).queryByRole("button", { name: "Edit UAN, ESI number and pension scheme" })).toBeNull();
  });

  // IMP-191 (E1): a member who first joined EPF from 1 Sep 2014 with pay above the ceiling is recorded outside EPS, with the date.
  it("records the employee outside the pension scheme with the date of first joining EPF", async () => {
    const user = userEvent.setup();
    const puts: unknown[] = [];
    const { api } = profileServer((c) => {
      if (c.url === "/employees/e-d/bank-accounts") return [200, { data: [] }];
      if (c.url === "/employees/e-d/pan") return [200, { status: "none", masked: null, updatedAt: null }];
      if (c.url === "/employees/e-d/statutory-numbers" && c.method === "GET")
        return [200, { uan: "100100100101", esiIpNumber: null, epsMember: true, epsExclusion: null, epfFirstJoinedOn: null, updatedAt: null }];
      if (c.url === "/employees/e-d/statutory-numbers" && c.method === "PUT") {
        puts.push(c.body);
        if (puts.length === 1)
          return [422, { type: "about:blank", title: "Invalid", status: 422, errors: [{ pointer: "/epfFirstJoinedOn", code: "before_cutoff", message: "x" }] }];
        return [200, { uan: "100100100101", esiIpNumber: null, epsMember: false, epsExclusion: "joined_above_ceiling", epfFirstJoinedOn: "2024-07-01", updatedAt: "2026-12-17T10:00:00Z" }];
      }
      return undefined;
    });
    const { container } = render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} canViewBank canManageBank />);
    await user.click(await screen.findByRole("tab", { name: "Bank & IDs" }));
    const card = await screen.findByRole("region", { name: "Statutory IDs" });
    await user.click(await within(card).findByRole("button", { name: "Edit UAN, ESI number and pension scheme" }));
    const dialog = screen.getByRole("dialog", { name: "UAN, ESI number and pension scheme" });
    expect(within(dialog).queryByLabelText(/First joined EPF on/)).toBeNull();
    await user.selectOptions(within(dialog).getByLabelText("Pension scheme (EPS)"), "joined_above_ceiling");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByText("Enter the date the person first joined EPF.")).toBeTruthy();
    expect(puts).toHaveLength(0);
    expect(await axeViolations(container)).toEqual([]);
    await user.type(within(dialog).getByLabelText("First joined EPF on"), "2010-07-01");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText(/stays in EPS on this ground/)).toBeTruthy();
    await user.clear(within(dialog).getByLabelText("First joined EPF on"));
    await user.type(within(dialog).getByLabelText("First joined EPF on"), "2024-07-01");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("status", { name: "Statutory IDs saved" })).textContent).toMatch(/pension scheme saved/);
    expect(puts[1]).toEqual({
      uan: "100100100101",
      esiIpNumber: null,
      epsMember: false,
      epsExclusion: "joined_above_ceiling",
      epfFirstJoinedOn: "2024-07-01",
      pfHigherWages: "none",
      epsHigherPension: false,
      epsDeferred: false,
    });
    expect(await within(card).findByText("Not in EPS: first joined EPF on 1 Jul 2024 with pay above the ceiling")).toBeTruthy();
  });

  // Z-21c: the PF options: the joint option for higher wages, the EPS-1995 higher pension and deferring the pension.
  it("records the PF options with the pension scheme", async () => {
    const user = userEvent.setup();
    const puts: unknown[] = [];
    const none = { uan: "100100100101", esiIpNumber: null, epsMember: true, epsExclusion: null, epfFirstJoinedOn: null, pfHigherWages: "none", epsHigherPension: false, epsDeferred: false, updatedAt: null };
    const { api } = profileServer((c) => {
      if (c.url === "/employees/e-d/bank-accounts") return [200, { data: [] }];
      if (c.url === "/employees/e-d/pan") return [200, { status: "none", masked: null, updatedAt: null }];
      if (c.url === "/employees/e-d/statutory-numbers" && c.method === "GET") return [200, none];
      if (c.url === "/employees/e-d/statutory-numbers" && c.method === "PUT") {
        puts.push(c.body);
        return [200, { ...none, pfHigherWages: "joint", epsHigherPension: true, epsDeferred: true, updatedAt: "2026-12-20T10:00:00Z" }];
      }
      return undefined;
    });
    const { container } = render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} canViewBank canManageBank />);
    await user.click(await screen.findByRole("tab", { name: "Bank & IDs" }));
    const card = await screen.findByRole("region", { name: "Statutory IDs" });
    expect(await within(card).findByText("Up to the wage ceiling")).toBeTruthy();
    await user.click(within(card).getByRole("button", { name: "Edit UAN, ESI number and pension scheme" }));
    const dialog = screen.getByRole("dialog", { name: "UAN, ESI number and pension scheme" });
    expect(within(dialog).queryByLabelText(/Higher pension under EPS 1995/)).toBeNull();
    await user.selectOptions(within(dialog).getByLabelText("PF on wages above the ceiling"), "joint");
    await user.click(within(dialog).getByLabelText(/Higher pension under EPS 1995/));
    await user.click(within(dialog).getByLabelText(/Defers the pension/));
    await user.selectOptions(within(dialog).getByLabelText("Pension scheme (EPS)"), "other");
    expect(within(dialog).queryByLabelText(/Higher pension under EPS 1995/)).toBeNull();
    expect(within(dialog).queryByLabelText(/Defers the pension/)).toBeNull();
    await user.selectOptions(within(dialog).getByLabelText("Pension scheme (EPS)"), "member");
    expect(await axeViolations(container)).toEqual([]);
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("status", { name: "Statutory IDs saved" })).textContent).toMatch(/pension scheme saved/);
    expect(puts[0]).toEqual({
      uan: "100100100101",
      esiIpNumber: null,
      epsMember: true,
      epsExclusion: null,
      epfFirstJoinedOn: null,
      pfHigherWages: "joint",
      epsHigherPension: true,
      epsDeferred: true,
    });
    expect(await within(card).findByText("Joint option: both contribute on the full wages; EPS-1995 higher pension")).toBeTruthy();
    expect(within(card).getByText("In EPS; pension deferred, EPS to 60")).toBeTruthy();
  });

  it("says when another employee already has the number", async () => {    const user = userEvent.setup();
    const { api } = profileServer((c) => {
      if (c.url === "/employees/e-d/bank-accounts") return [200, { data: [] }];
      if (c.url === "/employees/e-d/pan") return [200, { status: "none", masked: null, updatedAt: null }];
      if (c.url === "/employees/e-d/statutory-numbers" && c.method === "GET") return [200, { uan: null, esiIpNumber: null, epsMember: true, epsExclusion: null, epfFirstJoinedOn: null, updatedAt: null }];
      if (c.url === "/employees/e-d/statutory-numbers" && c.method === "PUT")
        return [409, { type: "about:blank", title: "In use", status: 409, code: "number_in_use" }];
      return undefined;
    });
    render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} canViewBank canManageBank />);
    await user.click(await screen.findByRole("tab", { name: "Bank & IDs" }));
    const card = await screen.findByRole("region", { name: "Statutory IDs" });
    await user.click(await within(card).findByRole("button", { name: "Edit UAN, ESI number and pension scheme" }));
    const dialog = screen.getByRole("dialog", { name: "UAN, ESI number and pension scheme" });
    await user.type(within(dialog).getByLabelText(/UAN/), "100100100101");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect((await within(dialog).findByRole("alert")).textContent).toMatch(/Another employee in this company already has this UAN or ESI insurance number/);
  });

  it("forgets a revealed PAN when the profile moves to another person", async () => {
    const user = userEvent.setup();
    const { api } = profileServer((c) => {
      if (c.url.endsWith("/bank-accounts")) return [200, { data: [] }];
      if (c.method === "GET" && c.url === "/employees/e-m") return [200, { ...record, id: "e-m", displayName: "Meena K" }, { etag: '"v1"' }];
      if (c.method === "GET" && c.url === "/employees/e-m/positions") return [200, { data: [] }];
      if (c.url === "/employees/e-d/pan") return [200, { status: "operative", masked: "•••••3412K", updatedAt: null }];
      if (c.url === "/employees/e-m/pan") return [200, { status: "operative", masked: "•••••7777M", updatedAt: null }];
      if (c.url === "/employees/e-d/pan/reveal") return [200, { pan: "ABCPN3412K" }];
      return undefined;
    });
    const { rerender } = render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} canViewBank canManageBank />);
    await user.click(await screen.findByRole("tab", { name: "Bank & IDs" }));
    const card = await screen.findByRole("region", { name: "Statutory IDs" });
    await user.click(await within(card).findByRole("button", { name: "Reveal PAN" }));
    await user.selectOptions(screen.getByLabelText("Reason"), "Employee request");
    await user.click(screen.getByRole("button", { name: "Reveal" }));
    expect(await within(card).findByText("ABCPN3412K")).toBeTruthy();

    rerender(<EmployeeProfile api={api} employeeId="e-m" canManage={false} canViewBank canManageBank />);
    expect(await screen.findByRole("heading", { level: 1, name: "Meena K" })).toBeTruthy();
    const tab = screen.getByRole("tab", { name: "Bank & IDs" });
    if (tab.getAttribute("aria-selected") !== "true") await user.click(tab);
    const next = await screen.findByRole("region", { name: "Statutory IDs" });
    expect(await within(next).findByText("•••••7777M")).toBeTruthy();
    expect(screen.queryByText("ABCPN3412K")).toBeNull();
  });

  // D-61 (c): HR sets a part-time share; the profile shows it.
  it("sets and shows a part-time share of the week (D-61)", async () => {
    const user = userEvent.setup();
    let sent: unknown;
    const { api } = profileServer((c) => {
      if (c.url === "/employees/e-d" && c.method === "GET") return [200, { ...record, workPercent: 100 }, { etag: '"v1"' }];
      if (c.method === "PATCH") {
        sent = c.body;
        return [200, { ...record, workPercent: 50 }, { etag: '"v2"' }];
      }
      return undefined;
    });
    render(<EmployeeProfile api={api} employeeId="e-d" canManage />);
    // The working time is on the Employment tab, under Role (UX-B-018).
    await user.click(await screen.findByRole("tab", { name: "Employment" }));
    const details = await screen.findByRole("region", { name: "Role" });
    expect(within(details).getByText("Working time").nextSibling?.textContent).toBe("Full time");
    await user.click(screen.getByRole("button", { name: "Edit profile" }));
    const dialog = screen.getByRole("dialog", { name: "Edit profile" });
    const share = within(dialog).getByLabelText("Working time") as HTMLSelectElement;
    expect(share.value).toBe("100");
    expect(Array.from(share.options).map((o) => o.textContent).slice(0, 3)).toEqual(["Full time (100%)", "Part time, 95%", "Part time, 90%"]);
    expect(share.options.length).toBe(19);
    await user.selectOptions(share, "50");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent).toEqual({ workPercent: 50 }));
    expect(within(await screen.findByRole("region", { name: "Role" })).getByText("Working time").nextSibling?.textContent).toBe("Part time, 50% of a full-time week");
  });

  it("shows the employment type, with a fixed term's end (Z-22a)", async () => {
    const { api } = profileServer((c) =>
      c.url === "/employees/e-d" && c.method === "GET" ? [200, { ...record, employmentType: "fixed_term", contractEnds: "2027-07-11" }, { etag: '"v1"' }] : undefined,
    );
    render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} />);
    await userEvent.setup().click(await screen.findByRole("tab", { name: "Employment" }));
    const details = await screen.findByRole("region", { name: "Role" });
    expect(within(details).getByText("Employment type").nextSibling?.textContent).toBe("Contract (fixed-term), ends 11 Jul 2027");
  });

  it("adds a Family tab when the caller sees the person's records (Z-22c)", async () => {
    const { api } = profileServer();
    const { rerender } = render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} />);
    await screen.findByRole("tab", { name: "Employment" });
    expect(screen.queryByRole("tab", { name: "Family" })).toBeNull();
    rerender(<EmployeeProfile api={api} employeeId="e-d" canManage={false} family={(p) => <p>Family of {p.name}</p>} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("tab", { name: "Family" }));
    expect(await screen.findByText(/^Family of /)).toBeTruthy();
  });

  it("adds an Assets tab for asset holders (Z-37a, D-27 (5))", async () => {
    const { api } = profileServer();
    const { rerender } = render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} />);
    await screen.findByRole("tab", { name: "Employment" });
    expect(screen.queryByRole("tab", { name: "Assets" })).toBeNull();
    rerender(<EmployeeProfile api={api} employeeId="e-d" canManage={false} assets={(p) => <p>Devices of {p.name}</p>} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("tab", { name: "Assets" }));
    expect(await screen.findByText(/^Devices of /)).toBeTruthy();
  });

  it("shows the recorded gender among the personal details", async () => {
    const { api } = profileServer();
    render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} />);
    await userEvent.setup().click(await screen.findByRole("tab", { name: "Personal" }));
    const details = await screen.findByRole("region", { name: "Personal details" });
    expect(within(details).getByText("Gender").nextSibling?.textContent).toBe("Female");
  });
});
describe("Employees as the export (UX-B-010, 013, 017, 018, 023, 049)", () => {
  it("puts the title and Add employee in the page header, with no inner Directory heading", async () => {
    const { api } = directoryServer();
    render(<EmployeeDirectory api={api} canViewRecords canManage header={{ title: "Employees", description: "Everyone at ACUBE.", actions: <a href="/hr/employees/import">Import employees</a> }} />);
    expect(screen.getByRole("heading", { level: 1, name: "Employees" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Directory" })).toBeNull();
    expect(screen.getByRole("link", { name: "Import employees" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add employee" })).toBeTruthy();
  });

  it("gives each row a View link for records holders", async () => {
    const { api } = directoryServer();
    render(<EmployeeDirectory api={api} canViewRecords canManage={false} />);
    const table = await screen.findByRole("table", { name: "Employees" });
    const row = within(table).getByRole("row", { name: /Divya Natarajan/ });
    expect(within(row).getByRole("link", { name: "View Divya Natarajan" }).getAttribute("href")).toBe("/hr/employees/e-d");
  });

  it("shows no match inside the table, not as a second card", async () => {
    const { api } = directoryServer((c) => (c.method === "GET" && c.url === "/employees" ? [200, { data: [], page: { limit: 25, nextCursor: null } }] : undefined));
    render(<EmployeeDirectory api={api} canViewRecords canManage={false} />);
    const table = await screen.findByRole("table", { name: "Employees" });
    expect(within(table).getByText("No one matches")).toBeTruthy();
  });

  it("calls the HR edit Edit profile, and follows the design's tab order", async () => {
    const { api } = profileServer();
    render(
      <EmployeeProfile api={api} employeeId="e-d" canManage canViewBank family={() => null} education={() => null} skills={() => null} documents={() => null} leave={() => null} separation={() => <p>Separation panel</p>} />,
    );
    expect(await screen.findByRole("button", { name: "Edit profile" })).toBeTruthy();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Overview", "Personal", "Employment", "Skills", "Bank & IDs", "Family", "Education", "Documents", "Leave", "Separation"]);
  });

  it("offers Initiate exit to exit managers, opening the Separation tab", async () => {
    const user = userEvent.setup();
    const { api } = profileServer();
    const { rerender } = render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} />);
    await screen.findByRole("tab", { name: "Employment" });
    expect(screen.queryByRole("button", { name: "Initiate exit" })).toBeNull();
    rerender(<EmployeeProfile api={api} employeeId="e-d" canManage={false} separation={() => <p>Separation panel</p>} />);
    await user.click(await screen.findByRole("button", { name: "Initiate exit" }));
    expect(screen.getByRole("tab", { name: "Separation" }).getAttribute("aria-selected")).toBe("true");
    expect(await screen.findByText("Separation panel")).toBeTruthy();
  });
});

// D-75 (UX-B-011): Export beside Add employee, for holders of employees.export only.
describe("EmployeeDirectory export", () => {
  it("shows Export in the header only to a holder of the directory export", async () => {
    const { api, calls } = directoryServer();
    const user = userEvent.setup();
    const { unmount } = render(<EmployeeDirectory api={api} canViewRecords canManage={false} header={{ title: "Employees" }} />);
    await screen.findByRole("table", { name: "Employees" });
    expect(screen.queryByRole("button", { name: "Export" })).toBeNull();
    unmount();
    render(<EmployeeDirectory api={api} canViewRecords canManage={false} header={{ title: "Employees" }} canExport />);
    await screen.findByRole("table", { name: "Employees" });
    await user.click(screen.getByRole("button", { name: "Export" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.url === "/employees/exports")).toBe(true));
  });
});
