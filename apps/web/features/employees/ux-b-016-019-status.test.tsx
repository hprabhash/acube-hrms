// UX-B-016, UX-B-019 (Profile.dc.html L1090-1097, L1125; owner decisions D-80 (1), (2), (3)): the
// hero's Online dot and "Verified by HR" mark, a records manager's "Mark verified", and the
// Overview's Profile strength from the company's items, each done or not. Fictional data.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { EmployeeProfile } from "./employees";
import { ProfileHero } from "./profile-hero";

const ref = (id: string, name: string) => ({ id, name });
const record = {
  id: "e-d", employeeCode: "ATS-000418", firstName: "Divya", middleName: null, lastName: "Natarajan", preferredName: null, displayName: "Divya Natarajan",
  workEmail: "divya@acube.example", mobilePhone: null, birthDate: null, gender: null, joiningDate: "2021-07-12", exitDate: null, employmentType: "full_time",
  workPercent: 100, contractEnds: null, hasSignIn: true, signInStatus: "active", status: "active",
  position: { branch: ref("b1", "Chennai"), department: ref("d1", "Engineering"), designation: ref("g1", "Engineer"), reportingManager: null },
  contact: null,
};
const strength = (done: string[]) => ({
  items: ["personal_email", "mobile", "bank_account", "family"].map((key) => ({ key, done: done.includes(key) })),
  done: done.length,
  total: 4,
});
const status = (over: Record<string, unknown> = {}) => ({ online: true, verified: null, cleared: null, strength: strength(["personal_email", "bank_account", "family"]), canVerify: true, ...over });

function server(on?: (c: Call) => Reply | undefined) {
  return routedApi((c) => {
    const special = on?.(c);
    if (special) return special;
    if (c.url === "/employees/e-d") return [200, record, { etag: '"v1"' }];
    if (c.url === "/employees/e-d/profile-status") return [200, status()];
    if (c.url === "/employees/e-d/positions") return [200, { data: [] }];
    return [500];
  });
}

describe("the hero's status (UX-B-016)", () => {
  it("shows the Online dot and the Verified by HR mark only when given", () => {
    const { rerender } = render(<ProfileHero headingId="h" name="Divya Natarajan" online verified={{ by: "Priya HR", at: "2026-12-20T05:30:00Z" }} />);
    expect(screen.getByRole("img", { name: "Online" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Verified by HR (Priya HR, 20 Dec 2026)" })).toBeTruthy();
    rerender(<ProfileHero headingId="h" name="Divya Natarajan" />);
    expect(screen.queryByRole("img", { name: "Online" })).toBeNull();
    expect(screen.queryByRole("img", { name: /Verified by HR/ })).toBeNull();
  });

  it("lets a records manager mark the record verified", async () => {
    const user = userEvent.setup();
    let verified = false;
    const { api, calls } = server((c) => {
      if (c.url === "/employees/e-d/verification") {
        verified = true;
        return [200, status({ verified: { by: "Priya HR", at: "2026-12-27T05:30:00Z" } })];
      }
      if (c.url === "/employees/e-d/profile-status" && verified) return [200, status({ verified: { by: "Priya HR", at: "2026-12-27T05:30:00Z" } })];
      return undefined;
    });
    const { container } = render(<EmployeeProfile api={api} employeeId="e-d" canManage today="2026-12-27" />);
    const h1 = await screen.findByRole("heading", { level: 1, name: "Divya Natarajan" });
    const hero = h1.closest("section")!;
    expect(await within(hero).findByRole("img", { name: "Online" })).toBeTruthy();
    await user.click(within(hero).getByRole("button", { name: "Mark verified" }));
    expect(await screen.findByRole("status", { name: "Marked verified" })).toBeTruthy();
    expect(calls.some((c) => c.method === "POST" && c.url === "/employees/e-d/verification")).toBe(true);
    expect(await within(hero).findByRole("img", { name: /Verified by HR \(Priya HR/ })).toBeTruthy();
    expect(within(hero).queryByRole("button", { name: "Mark verified" })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says what cleared the last verification, and offers no mark to others", async () => {
    const { api } = server((c) =>
      c.url === "/employees/e-d/profile-status" ? [200, status({ online: false, canVerify: false, cleared: { at: "2026-12-22T05:30:00Z", reason: "bank_account" } })] : undefined,
    );
    render(<EmployeeProfile api={api} employeeId="e-d" canManage={false} today="2026-12-27" />);
    const h1 = await screen.findByRole("heading", { level: 1, name: "Divya Natarajan" });
    const hero = h1.closest("section")!;
    expect(await within(hero).findByText("Verification cleared on 22 Dec 2026: the bank account changed.")).toBeTruthy();
    expect(within(hero).queryByRole("img", { name: "Online" })).toBeNull();
    expect(within(hero).queryByRole("button", { name: "Mark verified" })).toBeNull();
  });
});

describe("Profile strength (UX-B-019)", () => {
  it("counts the company's items, each done or not", async () => {
    const { api } = server();
    render(<EmployeeProfile api={api} employeeId="e-d" canManage today="2026-12-27" />);
    const panel = (await screen.findByRole("heading", { name: "Profile strength" })).closest("section")!;
    expect(within(panel).getByRole("img", { name: "Profile strength: 75%" })).toBeTruthy();
    // HR reads this card: it does not tell them to complete it for HR (IMP-428).
    expect(panel.textContent).toContain("1 of 4 details missing");
    expect(panel.textContent).not.toContain("so HR can verify");
    const items = within(panel).getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toEqual(["Personal email: done", "Mobile number: missing", "Bank account: done", "Family details: done"]);
  });
});
