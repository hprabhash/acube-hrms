// My profile (01-02 own view, 01-11 tabs; PORT-002, HR-009): the signed-in person's record
// and their bank accounts, masked, read-only until self-service edits are approved (HR-008).
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { MyBankAccounts, MyOverview } from "./my-profile";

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
};

describe("MyOverview", () => {
  it("shows the person's own record and how to change it", async () => {
    const { api } = routedApi((c) => (c.url === "/me/profile" ? [200, profile] : [500]));
    const { container } = render(<MyOverview api={api} />);
    expect(await screen.findByRole("heading", { level: 2, name: "Divya N" })).toBeTruthy();
    const facts = screen.getByRole("list", { name: "Key facts" });
    expect(facts.textContent).toMatch(/ATS-000418/);
    expect(facts.textContent).toMatch(/Karthik Raman/);
    expect(screen.getByText(/Senior Engineer/)).toBeTruthy();
    expect(screen.getByText(/ask HR/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says so when no employee record is linked", async () => {
    const { api } = routedApi(() => [200, { ...profile, employee: null }]);
    render(<MyOverview api={api} />);
    expect(await screen.findByText(/not linked to an employee record/)).toBeTruthy();
  });
});

describe("MyBankAccounts", () => {
  it("lists the person's own accounts masked", async () => {
    const { api } = routedApi(() => [
      200,
      { data: [{ id: "a1", accountHolderName: "Divya Natarajan", accountNumberLast4: "6789", ifsc: "HDFC0001234", isPrimary: true, verifiedAt: null }] },
    ]);
    const { container } = render(<MyBankAccounts api={api} />);
    const table = await screen.findByRole("table", { name: "My bank accounts" });
    expect(within(table).getAllByRole("row")[1]!.textContent).toMatch(/•••• 6789.*Divya Natarajan.*HDFC0001234.*Primary/);
    expect(screen.getByText(/ask HR/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows an empty state", async () => {
    const { api } = routedApi(() => [200, { data: [] }]);
    render(<MyBankAccounts api={api} />);
    expect(await screen.findByText("No bank account on record")).toBeTruthy();
  });
});
