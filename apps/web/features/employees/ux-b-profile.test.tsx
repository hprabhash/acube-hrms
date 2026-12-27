// HR's employee record as the export draws it (Profile.dc.html; UX-B-016, UX-B-018, UX-B-019): the
// hero with the name as the page's h1, the Personal and Employment split, and the Overview's stats
// strip and panels, each from a read the viewer may already make.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { EmployeeProfile } from "./employees";

const ref = (id: string, name: string) => ({ id, name });
const position = { branch: ref("b1", "Chennai head office"), department: ref("d1", "Engineering"), designation: ref("g1", "Senior Engineer"), grade: { id: "gr4", code: "G4", name: "Senior" }, reportingManager: { id: "e-k", employeeCode: "ATS-000002", displayName: "Karthik Raman" } };
const record = {
  id: "e-d",
  employeeCode: "ATS-000418",
  firstName: "Divya",
  middleName: null,
  lastName: "Natarajan",
  preferredName: "Divya N",
  displayName: "Divya N",
  workEmail: "divya@acube.example",
  mobilePhone: "+91 98401 23456",
  birthDate: "1995-03-14",
  gender: "female",
  joiningDate: "2021-07-12",
  exitDate: null,
  employmentType: "full_time",
  workPercent: 100,
  contractEnds: null,
  about: "Builds the services behind the retail products.",
  hasSignIn: true,
  signInStatus: "active",
  status: "active",
  position,
  contact: {
    mobilePhone: "+91 98401 23456",
    personalEmail: "divya.home@example.org",
    currentAddress: "12 Test Street",
    currentCity: "Chennai",
    currentPin: "600001",
    permanentAddress: null,
    permanentCity: null,
    permanentPin: null,
    emergencyContactName: "Ravi N",
    emergencyContactRelation: "Brother",
    emergencyContactPhone: "+91 90000 00002",
  },
};
const mate = (id: string, name: string, status = "active", title = "Engineer") => ({
  id,
  employeeCode: `ATS-${id}`,
  firstName: name,
  lastName: "X",
  preferredName: null,
  displayName: name,
  workEmail: null,
  status,
  position: { ...position, designation: ref("g2", title) },
});
const day = (date: string, kind: string, extra: object = {}) => ({ date, kind, punches: [], firstIn: null, lastOut: null, workedMinutes: 0, holiday: null, leave: null, correction: null, flag: null, marks: [], shift: null, workFromHome: false, ...extra });
const month = {
  month: "2026-12",
  lateDays: 0,
  correctionDays: 60,
  data: [
    day("2026-12-14", "worked", { workedMinutes: 480 }),
    day("2026-12-15", "worked", { workedMinutes: 450, workFromHome: true }),
    day("2026-12-16", "upcoming", { shift: { id: "s1", name: "General", startTime: "09:00", endTime: "18:00" } }),
    day("2026-12-25", "holiday", { holiday: "Christmas" }),
  ],
};
const balance = (code: string, name: string, available: string | null, allowance: string | null) => ({ year: 2026, leaveType: { id: code, code, name, paid: true }, allowance, carriedForward: "0", adjusted: "0", taken: "0", pending: "0", available });
const skills = {
  employeeId: "e-d",
  canEdit: false,
  canEndorse: false,
  canVerify: false,
  reminderDays: 60,
  skills: [{ id: "k1", name: "TypeScript", category: "languages_frameworks", proficiency: 4, years: 6, endorsedAt: null, endorsedBy: null, version: 1 }],
  certifications: [
    { id: "c1", name: "Cloud Architect", issuer: "Sample Cloud", issuedOn: "2024-03-01", expiresOn: "2027-03-01", credentialId: null, documentId: null, status: "valid", verifiedAt: null, verifiedBy: null, version: 1 },
    { id: "c2", name: "Scrum Master", issuer: "Sample Org", issuedOn: "2022-08-01", expiresOn: null, credentialId: null, documentId: null, status: "valid", verifiedAt: null, verifiedBy: null, version: 1 },
  ],
};

const leaveRequest = (id: string, startDate: string, endDate: string, status: string) => ({ id, startDate, endDate, status, leaveType: { id: "CL", code: "CL", name: "Casual leave", paid: true }, days: "2" });
function server(on?: (c: Call) => Reply | undefined) {
  return routedApi((c) => {
    const special = on?.(c);
    if (special) return special;
    if (c.method !== "GET") return [500];
    if (c.url === "/employees/e-d") return [200, record, { etag: '"v1"' }];
    if (c.url === "/employees/e-d/positions") return [200, { data: [] }];
    // D-80 (1)-(3): the profile's status, which every reader of the record may read.
    if (c.url === "/employees/e-d/profile-status") return [200, { online: false, verified: null, cleared: null, strength: { items: [{ key: "personal_email", done: true }, { key: "family", done: false }], done: 1, total: 2 }, canVerify: false }];
    if (c.url === "/employees/e-d/attendance/days") return [200, month];
    if (c.url === "/employees/e-d/leave/balances") return [200, { data: [balance("EL", "Earned leave", "11.5", "18"), balance("CL", "Casual leave", "5", "8"), balance("LOP", "Loss of pay", null, null)] }];
    if (c.url === "/employees/e-d/skills") return [200, skills];
    if (c.url === "/leave/requests") return [200, { data: [leaveRequest("l1", "2026-12-28", "2026-12-29", "approved"), leaveRequest("l2", "2027-01-05", "2027-01-05", "pending")], page: { limit: 25, nextCursor: null } }];
    if (c.url === "/employees")
      return [200, { data: [mate("e-a", "Asha"), { ...mate("e-d", "Divya N") }, mate("e-k", "Karthik Raman", "active", "Engineering Manager"), mate("e-x", "Xavier", "exited")], page: { limit: 25, nextCursor: null }, total: 4, statusCounts: { onboarding: 0, probation: 0, active: 3, on_notice: 0, exited: 1 } }];
    return [500];
  });
}

describe("the profile hero (UX-B-016)", () => {
  it("names the person in the page's h1, with the facts and a copy button for the employee ID", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { api } = server();
    const { container } = render(<EmployeeProfile api={api} employeeId="e-d" canManage canInvite separation={() => <p>Separation panel</p>} today="2026-12-16" />);
    const h1 = await screen.findByRole("heading", { level: 1, name: "Divya N" });
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    const hero = h1.closest("section")!;
    expect(within(hero).getByText("Senior Engineer")).toBeTruthy();
    expect(within(hero).getByText("Engineering · Chennai head office")).toBeTruthy();
    expect(within(hero).getByText("Signs in")).toBeTruthy();
    // The band's actions, the facts and the tabs are all inside the one card.
    expect(within(hero).getByRole("button", { name: "Edit profile" })).toBeTruthy();
    expect(within(hero).getByRole("button", { name: "Initiate exit" })).toBeTruthy();
    expect(within(hero).getByRole("tablist", { name: "Profile sections" })).toBeTruthy();
    const facts = within(hero).getByRole("list", { name: "Key facts" });
    expect(within(facts).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Work emaildivya@acube.example",
      "Mobile+91 98401 23456",
      "KRReports toKarthik Raman",
      "Employee IDATS-000418",
      "Joined12 Jul 2021",
    ]);
    expect(within(facts).getByRole("link", { name: "Karthik Raman" }).getAttribute("href")).toBe("/hr/employees/e-k");
    await user.click(within(facts).getByRole("button", { name: "Copy employee ID" }));
    expect(writeText).toHaveBeenCalledWith("ATS-000418");
    expect(await screen.findByRole("status", { name: "Copied ATS-000418" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("the Personal and Employment tabs (UX-B-018)", () => {
  it("follows the design's order, with Personal after Overview", async () => {
    const { api } = server();
    render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} canViewBank family={() => null} education={() => null} documents={() => null} leave={() => null} separation={() => null} today="2026-12-16" />);
    await screen.findByRole("heading", { level: 1, name: "Divya N" });
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Overview", "Personal", "Employment", "Bank & IDs", "Family", "Education", "Documents", "Leave", "Separation"]);
  });

  it("keeps the personal and contact lists on Personal, and nothing about the job", async () => {
    const user = userEvent.setup();
    const { api } = server();
    const { container } = render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} aadhaar={() => <section aria-label="Aadhaar">XXXX XXXX 4821</section>} today="2026-12-16" />);
    await user.click(await screen.findByRole("tab", { name: "Personal" }));
    const panel = screen.getByRole("tabpanel", { name: "Personal" });
    const personal = within(panel).getByRole("region", { name: "Personal details" });
    expect(Array.from(personal.querySelectorAll("dt")).map((d) => d.textContent)).toEqual(["First name", "Middle name", "Last name", "Preferred name", "Date of birth", "Gender"]);
    expect(within(personal).getByText("14 Mar 1995")).toBeTruthy();
    const contact = within(panel).getByRole("region", { name: "Contact details" });
    expect(Array.from(contact.querySelectorAll("dt")).map((d) => d.textContent)).toEqual(["Personal email", "Current address", "Permanent address", "Emergency contact"]);
    expect(within(contact).getByText(/12 Test Street/)).toBeTruthy();
    expect(within(panel).getByRole("region", { name: "Aadhaar" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("puts the role, the work location and the position history on Employment", async () => {
    const user = userEvent.setup();
    const { api } = server();
    const { container } = render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} attendance={() => null} today="2026-12-16" />);
    await user.click(await screen.findByRole("tab", { name: "Employment" }));
    const panel = screen.getByRole("tabpanel", { name: "Employment" });
    const role = within(panel).getByRole("region", { name: "Role" });
    expect(Array.from(role.querySelectorAll("dt")).map((d) => d.textContent)).toEqual(["Designation", "Department", "Reporting manager", "Employment type", "Working time", "Joining date", "Exit date", "Sign-in account"]);
    expect(within(role).getByText("Designation").nextSibling?.textContent).toBe("Senior Engineer");
    expect(within(role).getByText("Reporting manager").nextSibling?.textContent).toBe("Karthik Raman");
    const place = within(panel).getByRole("region", { name: "Work location" });
    expect(within(place).getByText("Branch").nextSibling?.textContent).toBe("Chennai head office");
    // The shift comes from the attendance month the viewer already reads for the Overview.
    expect((await within(place).findByText("Shift")).nextSibling?.textContent).toBe("General · 09:00–18:00");
    expect(within(panel).getByRole("region", { name: "Position history" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("leaves the shift out for a viewer who may not read attendance", async () => {
    const user = userEvent.setup();
    const { api, calls } = server();
    render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} today="2026-12-16" />);
    await user.click(await screen.findByRole("tab", { name: "Employment" }));
    const place = screen.getByRole("region", { name: "Work location" });
    expect(within(place).queryByText("Shift")).toBeNull();
    expect(calls.some((c) => c.url.includes("/attendance/"))).toBe(false);
  });
});

describe("the Overview (UX-B-019)", () => {
  it("draws the stats strip and the panels from the reads the viewer has", async () => {
    const user = userEvent.setup();
    const { api, calls } = server();
    const { container } = render(
      <EmployeeProfile
        api={api}
        employeeId="e-d"
        canManage={false}
        canViewDirectory
        leave={() => <p>Leave tab</p>}
        attendance={() => <p>Attendance tab</p>}
        skills={() => <p>Skills tab</p>}
        today="2026-12-16"
      />,
    );
    const panel = await screen.findByRole("tabpanel", { name: "Overview" });
    const glance = within(panel).getByRole("region", { name: "At a glance" });
    expect(within(glance).getByText("Tenure").nextSibling?.textContent).toBe("5y 5mSince 12 Jul 2021");
    // The designation's grade, with the designation beneath.
    expect(within(glance).getByText("Grade").nextSibling?.textContent).toBe("G4 · SeniorSenior Engineer");
    expect((await within(glance).findByText("16.5 days")).nextSibling?.textContent).toBe("Available in 2026");
    // Three people in the department have not left; the person is one of them.
    expect((await within(glance).findByText("3 people")).nextSibling?.textContent).toBe("Engineering");

    const about = within(panel).getByRole("region", { name: "About" });
    // The person's own paragraph, read with the record (00274).
    expect(within(about).getByText("Builds the services behind the retail products.")).toBeTruthy();
    expect(Array.from(about.querySelectorAll("dt")).map((d) => d.textContent)).toEqual(["Department", "Location", "Shift", "Employment", "Birthday", "Work anniversary"]);
    expect(within(about).getByText("Birthday").nextSibling?.textContent).toBe("14 March");
    expect(within(about).getByText("Work anniversary").nextSibling?.textContent).toBe("12 July · 6 years in 2027");

    const work = within(panel).getByRole("region", { name: "December at work" });
    expect(within(work).getByText("Worked").nextSibling?.textContent).toBe("1 day");
    expect(within(work).getByText("From home").nextSibling?.textContent).toBe("1 day");
    expect(within(work).getByText("Holiday").nextSibling?.textContent).toBe("1 day");
    // 930 minutes in the 16 days so far: 6.8 hours a week.
    expect(within(work).getByText("Avg week").nextSibling?.textContent).toBe("6.8h");
    expect(within(work).getByRole("img", { name: "December attendance, day by day" }).children).toHaveLength(4);

    const skillsPanel = within(panel).getByRole("region", { name: "Skills & certifications" });
    expect(within(skillsPanel).getByText("1 skill · 2 certifications")).toBeTruthy();
    expect(within(skillsPanel).getByText("TypeScript")).toBeTruthy();
    expect(within(skillsPanel).getByText("Cloud Architect")).toBeTruthy();

    const leave = within(panel).getByRole("region", { name: "Leave balance" });
    expect(within(leave).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Earned leave11.5 / 18", "Casual leave5 / 8", "Loss of payNo allowance"]);

    const team = within(panel).getByRole("region", { name: "Team" });
    expect(within(team).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["KRKarthik RamanEngineering ManagerManager", "AAshaEngineer"]);
    expect(within(team).getByRole("link", { name: "See all 3 in the directory" }).getAttribute("href")).toBe("/hr/employees");

    // D-80 (1): Profile strength from the company's items. Coming up lists the person's approved
    // leave from today; their holidays are a settings read, not the record's.
    expect(within(panel).getByRole("region", { name: "Profile strength" })).toBeTruthy();
    const coming = within(panel).getByRole("region", { name: "Coming up" });
    expect((await within(coming).findAllByRole("listitem")).map((li) => li.textContent)).toEqual(["28DecCasual leaveApproved leave · 28 Dec 2026 – 29 Dec 2026"]);
    expect(calls.find((c) => c.url === "/leave/requests")!.search).toBe("?limit=25&employeeId=e-d&status=approved&from=2026-12-16");
    expect(calls.find((c) => c.url === "/employees")!.search).toBe("?departmentId=d1");
    expect(calls.find((c) => c.url === "/employees/e-d/leave/balances")!.search).toBe("?year=2026");
    expect(calls.find((c) => c.url === "/employees/e-d/attendance/days")!.search).toBe("?month=2026-12");
    expect(await axeViolations(container)).toEqual([]);

    // A panel's action opens its tab.
    await user.click(within(leave).getByRole("button", { name: "Leave" }));
    expect(screen.getByRole("tab", { name: "Leave" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("Leave tab")).toBeTruthy();
  });

  it("counts the certifications on the Skills tab once they are loaded", async () => {
    const { api } = server();
    render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} skills={() => null} today="2026-12-16" />);
    const tab = await screen.findByRole("tab", { name: /^Skills/ });
    await waitFor(() => expect(within(tab).getByText("2")).toBeTruthy());
  });

  // D-77 (UX-B-018): the export counts the documents on its tab; from the record's document list,
  // read only for a viewer who may see the person's documents.
  it("counts the documents on the Documents tab for a viewer who may see them", async () => {
    const doc = (id: string) => ({ id, employeeId: "e-d", documentType: "pan_card", status: "verified", file: { id: "f" + id, filename: id + ".pdf", contentType: "application/pdf", sizeBytes: 1000 }, uploadedAt: "2026-12-01T05:00:00Z" });
    const { api, calls } = server((c) => (c.url === "/employees/e-d/documents" ? [200, { data: [doc("1"), doc("2"), doc("3")] }] : undefined));
    render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} documents={() => null} today="2026-12-16" />);
    const tab = await screen.findByRole("tab", { name: /^Documents/ });
    await waitFor(() => expect(within(tab).getByText("3")).toBeTruthy());
    const other = server((c) => (c.url === "/employees/e-d/documents" ? [200, { data: [] }] : undefined));
    render(<EmployeeProfile api={other.api} employeeId="e-d" canManage={false} today="2026-12-16" />);
    await screen.findAllByRole("tab", { name: "Overview" });
    expect(other.calls.some((c) => c.url === "/employees/e-d/documents")).toBe(false);
    expect(calls.filter((c) => c.url === "/employees/e-d/documents")).toHaveLength(1);
  });

  it("draws no panel, and makes no call, for a read the viewer has no right to", async () => {
    const { api, calls } = server();
    render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} today="2026-12-16" />);
    const panel = await screen.findByRole("tabpanel", { name: "Overview" });
    expect(within(panel).getByRole("region", { name: "About" })).toBeTruthy();
    expect(within(within(panel).getByRole("region", { name: "At a glance" })).getByText("Tenure")).toBeTruthy();
    for (const name of ["December at work", "Skills & certifications", "Leave balance", "Team"]) expect(within(panel).queryByRole("region", { name })).toBeNull();
    expect(screen.queryByText("Leave left")).toBeNull();
    // The profile's status is the record's own (D-80 (1)-(3)): every reader of the record reads it.
    expect(calls.map((c) => c.url).sort()).toEqual(["/employees/e-d", "/employees/e-d/profile-status"]);
  });

  it("never shows one person's figures under another's name", async () => {
    let release: (r: Reply) => void = () => {};
    const held = new Promise<Reply>((resolve) => {
      release = resolve;
    });
    const { api } = routedApi((c) => {
      if (c.url === "/employees/e-d") return [200, record, { etag: '"v1"' }];
      if (c.url === "/employees/e-m") return [200, { ...record, id: "e-m", displayName: "Meena K" }, { etag: '"v1"' }];
      if (c.url === "/employees/e-d/leave/balances") return [200, { data: [balance("EL", "Earned leave", "11.5", "18")] }];
      if (c.url === "/employees/e-m/leave/balances") return held;
      return [500];
    });
    const { rerender } = render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} leave={() => null} today="2026-12-16" />);
    expect(await screen.findByText("11.5 days")).toBeTruthy();
    rerender(<EmployeeProfile api={api} employeeId="e-m" canManage={false} leave={() => null} today="2026-12-16" />);
    expect(await screen.findByRole("heading", { level: 1, name: "Meena K" })).toBeTruthy();
    // Meena's balances have not arrived: Divya's are not shown in their place.
    expect(screen.queryByText("11.5 days")).toBeNull();
    expect(within(screen.getByRole("region", { name: "Leave balance" })).getByRole("status", { name: "Loading leave balance" })).toBeTruthy();
    release([200, { data: [balance("EL", "Earned leave", "3", "18")] }]);
    expect(await screen.findByText("3 days")).toBeTruthy();
  });

  it("says so in the panel when its read fails, with a retry", async () => {
    const { api } = server((c) => (c.url === "/employees/e-d/leave/balances" ? [500] : undefined));
    render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} leave={() => null} today="2026-12-16" />);
    const leave = await screen.findByRole("region", { name: "Leave balance" });
    expect(await within(leave).findByText(/The leave balance could not be loaded/)).toBeTruthy();
    expect(within(leave).getByRole("button", { name: /Try again|Retry/ })).toBeTruthy();
  });
});
