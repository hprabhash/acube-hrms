// My profile (01-02 own view, 01-11 tabs; PORT-002, HR-009): the signed-in person's record
// and their bank accounts, masked. Self-service edits and change requests (HR-008) are tested in
// profile-changes.test.tsx (IMP-143).
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { MyBankAccounts, MyProfileView } from "./my-profile";

const ref = (id: string, name: string) => ({ id, name });
const profile = {
  user: { id: "u1", email: "divya@acube.example", displayName: "Divya N" },
  employee: {
    id: "e-d",
    employeeCode: "ATS-000418",
    firstName: "Divya",
    lastName: "Natarajan",
    preferredName: "Divya N",
    displayName: "Divya N",
    workEmail: "divya@acube.example",
    status: "active",
    position: {
      branch: ref("b1", "Chennai head office"),
      department: ref("d1", "Engineering"),
      designation: ref("g1", "Senior Engineer"),
      reportingManager: { id: "e-k", employeeCode: "ATS-000002", displayName: "Karthik Raman" },
    },
  },
  contact: null,
  editable: [],
  hrOwned: ["workEmail", "position"],
  changeRequest: ["bankAccount", "pan"],
};

const view = { name: "Divya N", company: "ACUBE" };

describe("MyProfileView", () => {
  it("shows the person's own record and how to change it", async () => {
    const { api } = routedApi((c) => (c.url === "/me/profile" ? [200, profile] : [500]));
    const { container } = render(<MyProfileView api={api} section="personal" {...view} />);
    // The name is the page's h1, in the hero (UX-B-020).
    const facts = await screen.findByRole("list", { name: "Key facts" });
    expect(screen.getByRole("heading", { level: 1, name: "Divya N" })).toBeTruthy();
    expect(facts.textContent).toMatch(/ATS-000418/);
    expect(facts.textContent).toMatch(/Karthik Raman/);
    // In the header and again under "Held by HR" (position).
    expect(screen.getAllByText(/Senior Engineer/)).toHaveLength(2);
    expect(within(screen.getByRole("region", { name: "Held by HR" })).getByText(/ask HR/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows today's shift under the work location (IMP-147)", async () => {
    const day = { date: "2026-12-16", kind: "upcoming", punches: [], firstIn: null, lastOut: null, workedMinutes: 0, holiday: null, leave: null, correction: null, marks: [], shift: { id: "s1", name: "General", startTime: "09:00", endTime: "18:00" } };
    const { api } = routedApi((c) =>
      c.url === "/me/profile" ? [200, profile] : c.url === "/me/attendance/days" && c.search === "?month=2026-12" ? [200, { data: [day], lateDays: 0 }] : [500],
    );
    // The work location and the shift are on the Employment view (UX-B-021).
    render(<MyProfileView api={api} section="employment" today="2026-12-16" {...view} />);
    const place = await screen.findByRole("region", { name: "Work location" });
    expect(await within(place).findByText("General · 09:00–18:00")).toBeTruthy();
    expect(within(place).getByText("Chennai head office")).toBeTruthy();
  });

  it("says so when no employee record is linked", async () => {
    const { api } = routedApi(() => [200, { ...profile, employee: null }]);
    render(<MyProfileView api={api} section="overview" {...view} />);
    expect(await screen.findByText(/not linked to an employee record/)).toBeTruthy();
  });
});

describe("MyBankAccounts", () => {
  it("lists the person's own accounts masked", async () => {
    const { api } = routedApi((c) =>
      c.url === "/me/bank-accounts"
        ? [200, { data: [{ id: "a1", accountHolderName: "Divya Natarajan", accountNumberLast4: "6789", ifsc: "TEST0001234", isPrimary: true, verifiedAt: null }] }]
        : [200, { data: [] }],
    );
    const { container } = render(<MyBankAccounts api={api} />);
    const table = await screen.findByRole("table", { name: "My bank accounts" });
    expect(within(table).getAllByRole("row")[1]!.textContent).toMatch(/•••• 6789.*Divya Natarajan.*TEST0001234.*Primary/);
    expect(screen.getByRole("button", { name: "Change bank account" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows a closed account as closed, with HR's reason (IMP-220)", async () => {
    const { api } = routedApi((c) =>
      c.url === "/me/bank-accounts"
        ? [200, { data: [{ id: "a0", accountHolderName: "Divya Natarajan", accountNumberLast4: "1111", ifsc: "TEST0001234", isPrimary: false, verifiedAt: "2026-10-01T05:00:00Z", closedAt: "2026-11-02T05:00:00Z", closeReason: "Wrong IFSC" }] }]
        : [200, { data: [] }],
    );
    render(<MyBankAccounts api={api} />);
    const row = within(await screen.findByRole("table", { name: "My bank accounts" })).getAllByRole("row")[1]!;
    expect(row.textContent).toMatch(/Closed/);
    expect(row.textContent).toMatch(/Wrong IFSC/);
    expect(row.textContent).not.toMatch(/Verified/);
  });

  it("shows an empty state", async () => {
    const { api } = routedApi(() => [200, { data: [] }]);
    render(<MyBankAccounts api={api} />);
    expect(await screen.findByText("No bank account on record")).toBeTruthy();
  });
});
