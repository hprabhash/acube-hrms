// Family members and nominations (Z-22c, IMP-251; Profile.dc.html "Family"): the members and the
// three purposes as cards, adding a member, a purpose's nominees whose shares add up to 100% with a
// guardian for a minor, a nominee kept from removal, and HR's verification. Fictional people only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { FamilyPanel } from "./family";
import { sharesError } from "./family-client";

const spouse = {
  id: "m-1",
  fullName: "Arun Kumar",
  relation: "spouse",
  birthDate: "1992-02-03",
  gender: "male",
  bloodGroup: "O+",
  profession: "Architect",
  nationality: "Indian",
  mobile: "+91 98400 65432",
  address: null,
  minor: false,
  nominatedFor: ["epf"],
  version: 1,
};
const child = { ...spouse, id: "m-2", fullName: "Meena Kumar", relation: "child", birthDate: "2018-06-10", gender: "female", bloodGroup: null, profession: null, mobile: null, minor: true, nominatedFor: [], version: 1 };
const filing = { submittedAt: null, submittedBy: null, verifiedAt: null, verifiedBy: null, verifyBy: null };
const nomination = (purpose: string, nominees: unknown[] = [], over: Record<string, unknown> = {}) => ({ purpose, nominees, ...filing, ...over });
const family = (over: Record<string, unknown> = {}) => ({
  employeeId: "e-1",
  members: [spouse, child],
  nominations: [
    nomination("epf", [{ familyMemberId: "m-1", fullName: "Arun Kumar", relation: "spouse", sharePercent: "100.00", minor: false, guardianName: null, guardianRelation: null }], {
      submittedAt: "2026-12-18T05:00:00Z",
      submittedBy: "Asha A",
      verifyBy: "2027-01-17",
    }),
    nomination("gratuity"),
    nomination("group_insurance"),
  ],
  canVerify: false,
  ...over,
});

describe("nomination shares", () => {
  it("needs each purpose's shares to add up to 100%", () => {
    expect(sharesError(["60", "40"])).toBeUndefined();
    expect(sharesError(["33.33", "33.33", "33.34"])).toBeUndefined();
    expect(sharesError([])).toBeUndefined();
    expect(sharesError(["60"])).toBe("The shares add up to 60%. They must add up to 100%.");
    expect(sharesError(["60", "abc"])).toBe("Give each share as a percentage, up to two decimals.");
  });
});

describe("FamilyPanel", () => {
  it("shows the members and each purpose's nominees, with the guardian note", async () => {
    const { api } = routedApi((c) => (c.url === "/me/family" ? [200, family()] : [500]));
    const { container } = render(<FamilyPanel api={api} scope={{ kind: "me" }} timeZone="Asia/Kolkata" />);
    expect(await screen.findByText("Arun Kumar · Spouse")).toBeTruthy();
    expect(screen.getByText("Born 3 Feb 1992 · O+ · Architect · Indian · +91 98400 65432")).toBeTruthy();
    expect(screen.getByText("Meena Kumar · Child")).toBeTruthy();
    expect(screen.getByText("A guardian is required when a nominee is under 18")).toBeTruthy();
    expect(screen.getByText("EPF · Arun Kumar")).toBeTruthy();
    expect(screen.getByText(/Spouse · 100% · adult, no guardian needed/)).toBeTruthy();
    expect(screen.getByText(/Filed 18 Dec 2026 by Asha A · HR to verify by 17 Jan 2027/)).toBeTruthy();
    expect(screen.getByText("Gratuity")).toBeTruthy();
    expect(screen.getAllByText("No nominee yet")).toHaveLength(2);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("adds a family member", async () => {
    let added = false;
    const { api, calls } = routedApi((c) => {
      if (c.url === "/me/family/members" && c.method === "POST") {
        added = true;
        return [201, family()];
      }
      if (c.url === "/me/family") return [200, added ? family() : family({ members: [spouse], nominations: family().nominations })];
      return [500];
    });
    const user = userEvent.setup();
    render(<FamilyPanel api={api} scope={{ kind: "me" }} timeZone="Asia/Kolkata" />);
    await user.click(await screen.findByRole("button", { name: "Add a family member" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Used for insurance, nominations and emergencies")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Add member" }));
    expect(within(dialog).getByText("Enter the full name.")).toBeTruthy();
    await user.type(within(dialog).getByLabelText("Full name"), "Meena Kumar");
    await user.selectOptions(within(dialog).getByLabelText("Relation"), "child");
    await user.type(within(dialog).getByLabelText("Date of birth"), "2018-06-10");
    await user.click(within(dialog).getByRole("button", { name: "Add member" }));
    expect(await screen.findByText("Meena Kumar added. You can now add them as a nominee.")).toBeTruthy();
    const post = calls.find((c) => c.method === "POST");
    expect(post?.body).toEqual({ fullName: "Meena Kumar", relation: "child", birthDate: "2018-06-10" });
    expect(post?.headers.get("Idempotency-Key")).toBeTruthy();
  });

  it("saves a purpose's nominees: shares of 100% and a guardian for a minor", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/me/family/nominations/gratuity" && c.method === "PUT") return [200, family()];
      if (c.url === "/me/family") return [200, family()];
      return [500];
    });
    const user = userEvent.setup();
    render(<FamilyPanel api={api} scope={{ kind: "me" }} timeZone="Asia/Kolkata" />);
    await user.click(await screen.findByRole("button", { name: "Add Gratuity nominees" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Each purpose's shares must add up to 100%")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Add a nominee" }));
    await user.selectOptions(within(dialog).getByLabelText("Family member, nominee 1"), "m-1");
    await user.type(within(dialog).getByLabelText("Share %, nominee 1"), "60");
    await user.click(within(dialog).getByRole("button", { name: "Add a nominee" }));
    await user.selectOptions(within(dialog).getByLabelText("Family member, nominee 2"), "m-2");
    await user.type(within(dialog).getByLabelText("Share %, nominee 2"), "30");
    await user.click(within(dialog).getByRole("button", { name: "Save nominees" }));
    expect(within(dialog).getByText("The shares add up to 90%. They must add up to 100%.")).toBeTruthy();
    await user.clear(within(dialog).getByLabelText("Share %, nominee 2"));
    await user.type(within(dialog).getByLabelText("Share %, nominee 2"), "40");
    await user.click(within(dialog).getByRole("button", { name: "Save nominees" }));
    expect(within(dialog).getByText("Add a guardian for a nominee under 18.")).toBeTruthy();
    await user.type(within(dialog).getByLabelText("Guardian's name, nominee 2"), "Arun Kumar");
    await user.type(within(dialog).getByLabelText("Guardian's relation, nominee 2"), "Father");
    expect(await axeViolations(dialog)).toEqual([]);
    await user.click(within(dialog).getByRole("button", { name: "Save nominees" }));
    expect(await screen.findByText("Gratuity nominee saved. HR will file the updated nomination form.")).toBeTruthy();
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({
      nominees: [
        { familyMemberId: "m-1", sharePercent: "60" },
        { familyMemberId: "m-2", sharePercent: "40", guardianName: "Arun Kumar", guardianRelation: "Father" },
      ],
    });
  });

  it("keeps a nominee from removal, and removes another with its version", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/me/family/members/m-2" && c.method === "DELETE") return [204];
      if (c.url === "/me/family") return [200, family()];
      return [500];
    });
    const user = userEvent.setup();
    render(<FamilyPanel api={api} scope={{ kind: "me" }} timeZone="Asia/Kolkata" />);
    await screen.findByText("Arun Kumar · Spouse");
    expect(screen.queryByRole("button", { name: "Remove Arun Kumar" })).toBeNull();
    expect(screen.getByText(/Nominee for EPF/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Remove Meena Kumar" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Remove" }));
    expect(await screen.findByText("Meena Kumar removed.")).toBeTruthy();
    expect(calls.find((c) => c.method === "DELETE")?.headers.get("If-Match")).toBe('"1"');
  });

  it("lets HR verify a filed nomination, and shows who verified it", async () => {
    let verified = false;
    const hrScope = { kind: "employee" as const, employeeId: "e-1", name: "Asha A" };
    const done = () =>
      family({
        canVerify: true,
        nominations: [
          nomination("epf", family().nominations[0]?.nominees ?? [], { submittedAt: "2026-12-18T05:00:00Z", submittedBy: "Asha A", verifiedAt: "2026-12-19T05:00:00Z", verifiedBy: "Hema HR" }),
          nomination("gratuity"),
          nomination("group_insurance"),
        ],
      });
    const { api } = routedApi((c) => {
      if (c.url === "/employees/e-1/family/nominations/epf/verify") {
        verified = true;
        return [200, done()];
      }
      if (c.url === "/employees/e-1/family") return [200, verified ? done() : family({ canVerify: true })];
      return [500];
    });
    const user = userEvent.setup();
    render(<FamilyPanel api={api} scope={hrScope} timeZone="Asia/Kolkata" canManage />);
    await user.click(await screen.findByRole("button", { name: "Verify EPF nomination" }));
    expect(await screen.findByText("EPF nomination verified.")).toBeTruthy();
    expect(screen.getByText(/Verified 19 Dec 2026 by Hema HR/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Verify EPF nomination" })).toBeNull();
  });

  it("shows a records viewer the family without any change", async () => {
    const { api } = routedApi((c) => (c.url === "/employees/e-1/family" ? [200, family()] : [500]));
    render(<FamilyPanel api={api} scope={{ kind: "employee", employeeId: "e-1", name: "Asha A" }} timeZone="Asia/Kolkata" />);
    await screen.findByText("Arun Kumar · Spouse");
    expect(screen.queryByRole("button", { name: "Add a family member" })).toBeNull();
    expect(screen.queryByRole("button", { name: /(Add|Change) .* nominees/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Verify/ })).toBeNull();
  });
});
