// Z-51f (KL-100): the new joiner's "Get ready for day one" steps after the invitation, as the
// 2026-12-12 design's Activate wizard: confirm it's you and create a password are done by the
// invitation; then About you, Bank and IDs, and Documents, each through the self-service already
// built (contact details, a bank or PAN request to HR, Aadhaar's last 4 with consent, my documents).
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { WelcomeSteps } from "./welcome";

const profile = {
  user: { id: "u1", email: "arjun@tenant-a.example", displayName: "Arjun K" },
  employee: {
    id: "e-k",
    employeeCode: "ATS-000301",
    firstName: "Arjun",
    lastName: "K",
    preferredName: null,
    displayName: "Arjun K",
    workEmail: "arjun@tenant-a.example",
    status: "onboarding",
    position: null,
  },
  contact: { mobilePhone: null, personalEmail: null, currentAddress: null, currentCity: null, currentPin: null, permanentAddress: null, permanentCity: null, permanentPin: null, emergencyContactName: null, emergencyContactRelation: null, emergencyContactPhone: null },
  editable: ["mobilePhone", "personalEmail", "currentAddress", "currentCity", "currentPin", "emergencyContactName", "emergencyContactRelation", "emergencyContactPhone"],
  hrOwned: [],
};

function api(withEmployee = true) {
  return routedApi((c) => {
    if (c.url === "/me/profile") return [200, withEmployee ? profile : { ...profile, employee: null }, { etag: '"v1"' }];
    if (c.url === "/me/aadhaar") return [200, { state: "none", notice: { text: "Why we ask for it.", version: 1 } }];
    if (c.url === "/me/documents") return [200, { data: [] }];
    if (c.url === "/me/profile/change-requests") return [200, { data: [] }];
    return [404];
  });
}

describe("WelcomeSteps", () => {
  it("walks the joiner through About you, Bank and IDs and Documents", async () => {
    const user = userEvent.setup();
    const { api: client, calls } = api();
    const { container } = render(<WelcomeSteps api={client} timeZone="Asia/Kolkata" />);
    expect(await screen.findByRole("heading", { level: 1, name: "Hi Arjun, let's get you ready for day one." })).toBeTruthy();
    const steps = screen.getByRole("list", { name: "Steps" });
    expect(within(steps).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Confirm it's youDone",
      "Create passwordDone",
      "3About you", // the step's number, then its name
      "4Bank and IDs",
      "5Documents",
    ]);
    expect(within(steps).getByText("About you").closest("li")?.getAttribute("aria-current")).toBe("step");
    expect(await screen.findByRole("region", { name: "Contact details" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("heading", { level: 2, name: "Step 4 of 5: Bank and IDs" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Give your bank account" }));
    expect(await screen.findByRole("dialog", { name: "Change bank account" })).toBeTruthy();
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Give your PAN" }));
    expect(await screen.findByRole("dialog", { name: "Request a PAN correction" })).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(calls.some((c) => c.url === "/me/aadhaar")).toBe(true);

    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("heading", { level: 2, name: "Step 5 of 5: Documents" })).toBeTruthy();
    expect(calls.some((c) => c.url === "/me/documents")).toBe(true);
    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("heading", { level: 2, name: "Step 4 of 5: Bank and IDs" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("link", { name: "Finish and go to my dashboard" }).getAttribute("href")).toBe("/");
    expect(screen.getByRole("link", { name: "Do this later" }).getAttribute("href")).toBe("/");
  });

  it("sends someone with no employee record home", async () => {
    const { api: client } = api(false);
    render(<WelcomeSteps api={client} timeZone="Asia/Kolkata" />);
    expect(await screen.findByText(/nothing to fill in here/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to my dashboard" }).getAttribute("href")).toBe("/");
  });
});
