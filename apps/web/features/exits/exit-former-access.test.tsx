// Z-27f (owner decision D-14 (3)): once the last working day has ended, HR may give the leaver
// read-only access, at their personal email, to their payslips, tax declaration, letters and
// settlement statement, for the months the exit settings give. The Full & final tab shows the
// access, sends the invitation (again, if needed) and ends it early.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { FullFinalTab } from "./exit-settlement";
import { exitOf } from "./exits-test-data";
import type { Exit, FormerAccess } from "./exits-client";

const access = (over: Partial<FormerAccess> = {}): FormerAccess => ({
  email: "kavya.personal@tenant-a.example",
  grantedAt: "2027-02-01T05:00:00Z",
  expiresAt: "2028-01-29T18:30:00Z",
  lastDay: "2028-01-29",
  accepted: false,
  endedAt: null,
  open: true,
  ...over,
});

const confirmed = (over: Partial<Exit> = {}) => exitOf({ status: "settled", finalLastWorkingDay: "2027-01-29", ...over });

function show(exit: Exit, today: string, reply: (url: string, method: string) => [number, unknown] = () => [404, { status: 404 }]) {
  const { api, calls } = routedApi((c) => {
    if (c.url.endsWith("/former-access")) return reply(c.url, c.method);
    return [404, { status: 404 }];
  });
  const view = render(<FullFinalTab api={api} exit={exit} today={today} />);
  return { calls, ...view };
}

describe("Former-employee access", () => {
  it("is offered once the last working day has ended, and sends the invitation", async () => {
    const { calls, container } = show(confirmed(), "2027-02-01", () => [200, access()]);
    const box = await screen.findByRole("region", { name: "Former-employee access" });
    expect(box.textContent).toContain("Their sign-in ended on their last working day");
    await userEvent.type(within(box).getByLabelText("Personal email"), "kavya.personal@tenant-a.example");
    await userEvent.click(within(box).getByRole("button", { name: "Send the invitation" }));
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ personalEmail: "kavya.personal@tenant-a.example" });
    expect(await within(box).findByText(/Invited at kavya.personal@tenant-a.example/)).toBeTruthy();
    expect(box.textContent).toContain("Open to 29 Jan 2028");
    expect(within(box).getByRole("button", { name: "End access" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("is not offered before the last working day has ended", () => {
    show(confirmed(), "2027-01-29");
    expect(screen.queryByRole("region", { name: "Former-employee access" })).toBeNull();
    show(exitOf({ status: "accepted", finalLastWorkingDay: null }), "2027-02-01");
    expect(screen.queryByRole("region", { name: "Former-employee access" })).toBeNull();
  });

  it("shows an access in use, and ends it", async () => {
    const { calls } = show(confirmed({ formerAccess: access({ accepted: true }) }), "2027-03-01", () => [
      200,
      access({ accepted: true, open: false, endedAt: "2027-03-01T05:00:00Z" }),
    ]);
    const box = await screen.findByRole("region", { name: "Former-employee access" });
    expect(box.textContent).toContain("Signed in at kavya.personal@tenant-a.example");
    await userEvent.click(within(box).getByRole("button", { name: "End access" }));
    expect(calls.some((c) => c.method === "DELETE")).toBe(true);
    expect(await within(box).findByText(/Ended on 1 Mar 2027/)).toBeTruthy();
    expect(within(box).getByRole("button", { name: "Send the invitation" })).toBeTruthy();
  });

  it("says why an invitation is refused", async () => {
    show(confirmed(), "2027-02-01", () => [409, { status: 409, code: "email_taken", title: "Taken" }]);
    const box = await screen.findByRole("region", { name: "Former-employee access" });
    await userEvent.type(within(box).getByLabelText("Personal email"), "taken@tenant-a.example");
    await userEvent.click(within(box).getByRole("button", { name: "Send the invitation" }));
    expect(await within(box).findByText("This email belongs to another account. Ask the person for another one.")).toBeTruthy();
  });
});
