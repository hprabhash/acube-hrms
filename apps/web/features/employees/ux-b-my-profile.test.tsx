// My profile as the export draws it (Profile.dc.html self view; UX-B-019, UX-B-020, UX-B-021,
// UX-B-022): one hero with the person's name as the h1, the tabs inside it and "Request a change"
// on the band; the Overview's panels; and the Personal and Employment views, which only re-arrange
// what the person already sees.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { MyProfileView } from "./my-profile";
import { MyProfileHero } from "./profile-header";

const ref = (id: string, name: string) => ({ id, name });
const position = { branch: ref("b1", "Chennai head office"), department: ref("d1", "Engineering"), designation: ref("g1", "Senior Engineer"), reportingManager: { id: "e-k", employeeCode: "ATS-000002", displayName: "Karthik Raman" } };
const employee = { id: "e-d", employeeCode: "ATS-000418", firstName: "Divya", lastName: "Natarajan", preferredName: "Divya N", displayName: "Divya N", workEmail: "divya@acube.example", status: "active", position };
const contact = {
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
};
const profile = {
  user: { id: "u1", email: "divya@acube.example", displayName: "Divya N" },
  employee,
  contact,
  editable: ["mobilePhone", "personalEmail", "currentAddress"],
  hrOwned: ["workEmail", "position", "reportingManager", "legalName"],
  changeRequest: ["bankAccount", "pan"],
};
const day = (date: string, kind: string, extra: object = {}) => ({ date, kind, punches: [], firstIn: null, lastOut: null, workedMinutes: 0, holiday: null, leave: null, correction: null, flag: null, marks: [], shift: null, workFromHome: false, ...extra });
const month = {
  month: "2026-12",
  lateDays: 0,
  correctionDays: 60,
  data: [day("2026-12-15", "worked", { workedMinutes: 480 }), day("2026-12-16", "upcoming", { shift: { id: "s1", name: "General", startTime: "09:00", endTime: "18:00" } })],
};
const balance = (code: string, name: string, available: string | null, allowance: string | null) => ({ year: 2026, leaveType: { id: code, code, name, paid: true }, allowance, carriedForward: "0", adjusted: "0", taken: "0", pending: "0", available });
const skills = {
  employeeId: "e-d",
  canEdit: true,
  canEndorse: false,
  canVerify: false,
  reminderDays: 60,
  skills: [{ id: "k1", name: "TypeScript", category: "languages_frameworks", proficiency: 4, years: 6, endorsedAt: null, endorsedBy: null, version: 1 }],
  certifications: [],
};
const holiday = (id: string, date: string, name: string) => ({ id, date, name, optional: false, tentative: false, branch: null, choice: null });
const mate = (id: string, name: string) => ({ ...employee, id, employeeCode: `ATS-${id}`, displayName: name, workEmail: null, position: { ...position, designation: ref("g2", "Engineer") } });

const leaveRequest = (id: string, startDate: string, endDate: string, status: string) => ({ id, startDate, endDate, status, leaveType: { id: "CL", code: "CL", name: "Casual leave", paid: true }, days: "2" });
function server(mine: object = profile, on?: (c: Call) => Reply | undefined) {
  return routedApi((c) => {
    const special = on?.(c);
    if (special) return special;
    if (c.method !== "GET") return [500];
    if (c.url === "/me/profile") return [200, mine, { etag: '"v1"' }];
    if (c.url === "/me/profile-status") return [200, { online: false, verified: null, cleared: null, strength: { items: [{ key: "personal_email", done: true }, { key: "family", done: false }], done: 1, total: 2 }, canVerify: false }];
    if (c.url === "/me/attendance/days") return [200, month];
    if (c.url === "/me/leave/balances") return [200, { data: [balance("EL", "Earned leave", "11.5", "18")] }];
    if (c.url === "/me/skills") return [200, skills];
    if (c.url === "/me/leave/requests")
      return [200, { data: [leaveRequest("l1", "2026-12-28", "2026-12-29", "approved"), leaveRequest("l2", "2026-12-30", "2026-12-30", "pending"), leaveRequest("l0", "2026-12-01", "2026-12-02", "approved")], page: { limit: 100, nextCursor: null } }];
    if (c.url === "/me/holidays") return [200, { data: c.search === "?year=2026" ? [holiday("h0", "2026-01-26", "Republic Day"), holiday("h1", "2026-12-25", "Christmas")] : [holiday("h2", "2027-01-14", "Pongal")] }];
    if (c.url === "/employees") return [200, { data: [mate("e-a", "Asha"), employee], page: { limit: 25, nextCursor: null } }];
    return [500];
  });
}

const view = { name: "Divya N", company: "ACUBE Technology Services" };

describe("the My profile hero (UX-B-020, UX-B-021, UX-B-022)", () => {
  it("is one card: the name as the h1, the facts, and the section tabs", async () => {
    const { api } = server();
    const { container } = render(<MyProfileView api={api} section="personal" today="2026-12-16" {...view} />);
    const facts = await screen.findByRole("list", { name: "Key facts" });
    const h1 = screen.getByRole("heading", { level: 1, name: "Divya N" });
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    // The person is named once: no second identity card under the hero.
    expect(screen.queryByRole("heading", { level: 2, name: "Divya N" })).toBeNull();
    const hero = h1.closest("section")!;
    expect(hero.contains(facts)).toBe(true);
    // IMP-424 (owner: too tall): the name, the action and the facts share one band above the tabs.
    const band = hero.querySelector("[data-hero-band]")!;
    for (const el of [h1, facts, within(hero).getByRole("button", { name: "Request a change" })]) expect(band.contains(el)).toBe(true);
    expect(within(hero).getByText("Senior Engineer")).toBeTruthy();
    expect(within(hero).getByText("Engineering · Chennai head office")).toBeTruthy();
    expect(within(hero).getByText("ACUBE Technology Services")).toBeTruthy();
    expect(within(hero).getByText("Active")).toBeTruthy();
    // The directory gave no joining date to this person, so none is drawn.
    expect(within(facts).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Work emaildivya@acube.example", "Mobile+91 98401 23456", "KRReports toKarthik Raman", "Employee IDATS-000418"]);
    expect(within(facts).getByRole("button", { name: "Copy employee ID" })).toBeTruthy();
    // The person's manager is not a link: they may not open another person's record.
    expect(within(facts).queryByRole("link")).toBeNull();

    const nav = within(hero).getByRole("navigation", { name: "Profile sections" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((a) => a.textContent)).toEqual(["Overview", "Personal", "Employment", "Skills", "Bank & IDs", "Family", "Education", "Documents", "Separation", "Notifications", "Security"]);
    expect(links.map((a) => a.getAttribute("href")).slice(0, 4)).toEqual(["/me/profile", "/me/profile/personal", "/me/profile/employment", "/me/profile/skills"]);
    expect(links.filter((a) => a.getAttribute("aria-current") === "page").map((a) => a.textContent)).toEqual(["Personal"]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows the joining date when the API gives it", async () => {
    const { api } = server({ ...profile, employee: { ...employee, joiningDate: "2021-07-12" } });
    render(<MyProfileView api={api} section="personal" today="2026-12-16" {...view} />);
    const facts = await screen.findByRole("list", { name: "Key facts" });
    expect(within(facts).getByText("Joined").nextSibling?.textContent).toBe("12 Jul 2021");
  });

  it("offers Request a change on the band, which asks HR through the existing request", async () => {
    const user = userEvent.setup();
    const { api, calls } = server(profile, (c) => {
      if (c.url === "/me/change-requests" && c.method === "POST") return [201, { id: "r1", changeType: "personal_details", status: "pending" }];
      if (c.url === "/me/change-requests") return [200, { data: [] }];
      if (c.url === "/me/documents") return [200, { data: [] }];
      return undefined;
    });
    render(<MyProfileView api={api} section="employment" today="2026-12-16" {...view} />);
    await screen.findByRole("list", { name: "Key facts" });
    const hero = screen.getByRole("heading", { level: 1 }).closest("section")!;
    await user.click(within(hero).getByRole("button", { name: "Request a change" }));
    const dialog = screen.getByRole("dialog", { name: "Ask HR to change" });
    await user.selectOptions(within(dialog).getByLabelText("What should change"), "legalName");
    await user.type(within(dialog).getByLabelText("First name"), "Divya");
    await user.type(within(dialog).getByLabelText("Last name"), "Raman");
    await user.click(within(dialog).getByRole("button", { name: "Send to HR" }));
    expect(await screen.findByText("Request sent. HR reviews the new value and you're told when it's decided.")).toBeTruthy();
    expect(calls.find((c) => c.url === "/me/change-requests" && c.method === "POST")!.body).toEqual({ changeType: "personal_details", details: { field: "legal_name", firstName: "Divya", lastName: "Raman" } });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("leads to adding a mobile number when there is none and the person may add it (IMP-423)", async () => {
    const { api } = server({ ...profile, contact: { ...contact, mobilePhone: null } });
    render(<MyProfileView api={api} section="personal" today="2026-12-16" {...view} />);
    const facts = await screen.findByRole("list", { name: "Key facts" });
    expect(within(facts).getByRole("link", { name: "Add a mobile number" }).getAttribute("href")).toBe("/me/profile/personal");
  });

  it("draws no Request a change when HR holds nothing the person can ask about", async () => {
    const { api } = server({ ...profile, hrOwned: [] });
    render(<MyProfileView api={api} section="personal" today="2026-12-16" {...view} />);
    await screen.findByRole("list", { name: "Key facts" });
    expect(screen.queryByRole("button", { name: "Request a change" })).toBeNull();
  });

  it("keeps the name and the tabs on a section page when the profile cannot be read", async () => {
    const { api } = routedApi(() => [403, { code: "forbidden" }]);
    const { container } = render(<MyProfileHero api={api} current="security" {...view} />);
    expect(screen.getByRole("heading", { level: 1, name: "Divya N" })).toBeTruthy();
    const nav = screen.getByRole("navigation", { name: "Profile sections" });
    expect(within(nav).getByRole("link", { name: "Security" }).getAttribute("aria-current")).toBe("page");
    // Nothing is guessed: no facts, no action.
    expect(screen.getByText("ACUBE Technology Services")).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("status", { name: "Loading your details" })).toBeNull());
    expect(screen.queryByRole("list", { name: "Key facts" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Request a change" })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("names an account with no employee record from the session, with no facts", async () => {
    const { api } = server({ ...profile, employee: null, contact: null, hrOwned: [] });
    render(<MyProfileView api={api} section="overview" today="2026-12-16" {...view} />);
    expect(await screen.findByText(/not linked to an employee record/)).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "Divya N" })).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Key facts" })).toBeNull();
  });
});

describe("the My profile Overview (UX-B-019)", () => {
  it("draws the stats and the panels from the person's own reads", async () => {
    // The person's own joining date and paragraph come with My profile (UX-B-019, 00274).
    const { api, calls } = server({ ...profile, joiningDate: "2021-07-12", about: "Builds the services behind the retail products.", employee: { ...employee, position: { ...position, grade: { id: "gr4", code: "G4", name: "Senior" } } } });
    const { container } = render(<MyProfileView api={api} section="overview" today="2026-12-16" {...view} />);
    const glance = await screen.findByRole("region", { name: "At a glance" });
    expect(within(glance).getByText("Tenure").nextSibling?.textContent).toBe("5y 5mSince 12 Jul 2021");
    expect(within(glance).getByText("Grade").nextSibling?.textContent).toBe("G4 · SeniorSenior Engineer");
    expect((await within(glance).findByText("11.5 days")).nextSibling?.textContent).toBe("Available in 2026");

    const about = screen.getByRole("region", { name: "About" });
    expect((await within(about).findByText("Shift")).nextSibling?.textContent).toBe("General · 09:00–18:00");
    // Nothing the person could not see before: no birthday, no employment type.
    expect(Array.from(about.querySelectorAll("dt")).map((d) => d.textContent)).toEqual(["Department", "Location", "Shift", "Work anniversary"]);
    // IMP-423: asked for once, on the band; the card no longer repeats it.
    expect(within(about).queryByRole("button", { name: "Request a change" })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Request a change" })).toHaveLength(1);
    expect(within(about).getByText("Builds the services behind the retail products.")).toBeTruthy();
    expect(within(about).getByRole("button", { name: "Edit about" })).toBeTruthy();

    const work = screen.getByRole("region", { name: "December at work" });
    expect(within(work).getByText("Worked").nextSibling?.textContent).toBe("1 day");
    expect(within(work).getByRole("link", { name: "Attendance" }).getAttribute("href")).toBe("/attendance");
    const mySkills = screen.getByRole("region", { name: "Skills & certifications" });
    expect(await within(mySkills).findByText("TypeScript")).toBeTruthy();
    expect(within(mySkills).getByRole("link", { name: "View all" }).getAttribute("href")).toBe("/me/profile/skills");
    const leave = screen.getByRole("region", { name: "Leave balance" });
    expect((await within(leave).findAllByRole("listitem")).map((li) => li.textContent)).toEqual(["Earned leave11.5 / 18"]);
    expect(within(leave).getByRole("link", { name: "Apply" }).getAttribute("href")).toBe("/leave?apply=1");
    const coming = screen.getByRole("region", { name: "Coming up" });
    expect((await within(coming).findAllByRole("listitem")).map((li) => li.textContent)).toEqual([
      "25DecChristmasHoliday · 25 Dec 2026",
      "28DecCasual leaveApproved leave · 28 Dec 2026 – 29 Dec 2026",
      "14JanPongalHoliday · 14 Jan 2027",
    ]);

    // No directory right: no Team panel and no directory call. Profile strength from the company's items (D-80 (1)).
    expect(screen.queryByRole("region", { name: "Team" })).toBeNull();
    expect(calls.some((c) => c.url === "/employees")).toBe(false);
    expect(within(await screen.findByRole("region", { name: "Profile strength" })).getByRole("img", { name: "Profile strength: 50%" })).toBeTruthy();
    // IMP-423: what is missing comes first, as a link to where it is filled in; what is done is plain.
    const items = within(await screen.findByRole("region", { name: "Profile strength" })).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual(["Family details: missing", "Personal email: done"]);
    expect(within(items[0]!).getByRole("link", { name: /Family details/ }).getAttribute("href")).toBe("/me/profile/family");
    expect(within(items[1]!).queryByRole("link")).toBeNull();
    // Coming up is in the first column, under the skills.
    expect(mySkills.parentElement!.contains(screen.getByRole("region", { name: "Coming up" }))).toBe(true);
    // Today is marked in the month.
    expect(work.querySelector('[data-today]')?.textContent).toBe("16");
    expect(calls.filter((c) => c.url === "/me/profile")).toHaveLength(1);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("lets the person write their About paragraph, against the profile's version", async () => {
    const user = userEvent.setup();
    const after = { ...profile, about: "I look after the payroll services." };
    const { api, calls } = server(profile, (c) => (c.method === "PUT" && c.url === "/me/profile/about" ? [200, after, { etag: '"v2"' }] : undefined));
    render(<MyProfileView api={api} section="overview" today="2026-12-16" {...view} />);
    const about = await screen.findByRole("region", { name: "About" });
    expect(within(about).getByText("Add a few lines about your work for your colleagues.")).toBeTruthy();
    await user.click(within(about).getByRole("button", { name: "Add about" }));
    const box = within(about).getByRole("textbox", { name: "About you" });
    expect(box.getAttribute("maxlength")).toBe("500");
    await user.type(box, "I look after the payroll services.");
    expect(within(about).getByText("34 of 500")).toBeTruthy();
    await user.click(within(about).getByRole("button", { name: "Save" }));
    expect(await within(about).findByText("I look after the payroll services.")).toBeTruthy();
    const put = calls.find((c) => c.method === "PUT" && c.url === "/me/profile/about")!;
    expect(put.body).toEqual({ about: "I look after the payroll services." });
    expect(put.headers.get("If-Match")).toBe('"v1"');
    expect(within(about).queryByRole("textbox")).toBeNull();
    expect(within(about).getByRole("button", { name: "Edit about" })).toBeTruthy();
  });

  it("draws the Team panel for someone who may read the directory", async () => {
    const { api, calls } = server();
    render(<MyProfileView api={api} section="overview" today="2026-12-16" canViewDirectory {...view} />);
    const team = await screen.findByRole("region", { name: "Team" });
    expect((await within(team).findAllByRole("listitem")).map((li) => li.textContent)).toEqual(["KRKarthik RamanManager", "AAshaEngineer"]);
    expect(calls.find((c) => c.url === "/employees")!.search).toBe("?departmentId=d1");
  });
});

describe("the Personal and Employment views (UX-B-021)", () => {
  it("says what the person has not added yet, not a dash (IMP-425)", async () => {
    const { api } = server({ ...profile, contact: { ...contact, mobilePhone: null } });
    render(<MyProfileView api={api} section="personal" today="2026-12-16" {...view} />);
    const card = await screen.findByRole("region", { name: "Contact details" });
    expect(card.textContent).not.toContain("—");
    expect(within(card).getByText("Mobile").nextSibling?.textContent).toBe("Not added yet");
  });

  it("shows the contact details and what HR holds on Personal", async () => {
    const { api } = server();
    const { container } = render(<MyProfileView api={api} section="personal" today="2026-12-16" {...view} />);
    const contactCard = await screen.findByRole("region", { name: "Contact details" });
    expect(within(contactCard).getByText("+91 98401 23456")).toBeTruthy();
    expect(within(contactCard).getByRole("button", { name: "Edit contact details" })).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Held by HR" })).getByRole("button", { name: "Ask HR to change" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "At a glance" })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows the role and the work location on Employment, read-only", async () => {
    const { api } = server();
    const { container } = render(<MyProfileView api={api} section="employment" today="2026-12-16" {...view} />);
    const role = await screen.findByRole("region", { name: "Role" });
    expect(Array.from(role.querySelectorAll("dt")).map((d) => d.textContent)).toEqual(["Designation", "Department", "Reporting manager"]);
    expect(within(role).getByText("Designation").nextSibling?.textContent).toBe("Senior Engineer");
    expect(within(role).getByText("Reporting manager").nextSibling?.textContent).toBe("Karthik Raman");
    const place = screen.getByRole("region", { name: "Work location" });
    expect(within(place).getByText("Branch").nextSibling?.textContent).toBe("Chennai head office");
    expect((await within(place).findByText("General · 09:00–18:00")).previousSibling?.textContent).toBe("Shift");
    expect(within(role).queryByRole("button")).toBeNull();
    expect(within(place).queryByRole("button")).toBeNull();
    expect(screen.queryByRole("region", { name: "Contact details" })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });
});
