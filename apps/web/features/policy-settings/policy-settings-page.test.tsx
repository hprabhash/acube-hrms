// Admin › Policy settings (IMP-152; owner directives of 2026-12-16): every area the caller may see,
// with its version, from when it applies, its source and who changed it; statutory areas marked
// provisional; the org admin's lock with who and why; the closed-period line; the history; and
// Lock and Unlock with a reason for org admins only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { PolicySettingsPage } from "./policy-settings-page";
import { areas, history, scheduled, type AreasOptions } from "./test-fixtures";

function api(o: AreasOptions = {}, extra?: (c: Call) => Reply | undefined) {
  let locked = o.locked ?? false;
  let cancelledOnce = false;
  return routedApi((c) => {
    const r = extra?.(c);
    if (r) return r;
    if (c.url === "/policy-settings") return [200, areas({ ...o, locked })];
    if (c.url === "/policy-settings/attendance/versions") return [200, history()];
    if (c.url === "/policy-settings/attendance/scheduled-changes") return [200, scheduled(cancelledOnce)];
    if (c.url === "/policy-settings/attendance/scheduled-changes/0190a0a0-0000-7000-8000-000000002401" && c.method === "DELETE") {
      cancelledOnce = true;
      return [204];
    }
    if (c.url === "/policy-settings/attendance/lock" && c.method === "POST") {
      locked = true;
      return [200, areas({ ...o, locked }).data.find((a) => a.area === "attendance")];
    }
    if (c.url === "/policy-settings/attendance/unlock" && c.method === "POST") {
      locked = false;
      return [200, areas({ ...o, locked }).data.find((a) => a.area === "attendance")];
    }
    return [500];
  });
}

const card = (name: string) => screen.getByRole("article", { name });

describe("PolicySettingsPage", () => {
  it("shows each area with its version, dates, source and lock state", async () => {
    const { api: client } = api();
    const { container } = render(<PolicySettingsPage api={client} timeZone="Asia/Kolkata" />);
    await screen.findByRole("article", { name: "Attendance rules and shifts" });
    expect(screen.getAllByRole("article")).toHaveLength(3);
    const a = card("Attendance rules and shifts");
    expect(within(a).getByText("Version 2")).toBeTruthy();
    expect(within(a).getByText("From 1 Dec 2026")).toBeTruthy();
    expect(within(a).getByText("Source: Company setting")).toBeTruthy();
    expect(within(a).getByText(/Changed by Sana Shifts on 16 Dec 2026/)).toBeTruthy();
    expect(within(a).getByText("Payroll is approved up to 30 Nov 2026: changes apply from 1 Dec 2026.")).toBeTruthy();
    expect(within(a).getByText("Not locked")).toBeTruthy();
    expect(within(a).getByRole("link", { name: "Open settings" }).getAttribute("href")).toBe("/hr/attendance?tab=shifts");
    const p = card("Payroll settings and salary components");
    expect(within(p).getByText("Owner-approved; awaiting adviser confirmation")).toBeTruthy();
    expect(within(p).getByText("From the start")).toBeTruthy();
    expect(within(p).getByText("Default, not changed by anyone in the company")).toBeTruthy();
    // An area with no screen has no link.
    expect(within(card("Project dashboard and planner")).queryByRole("link", { name: "Open settings" })).toBeNull();
    expect(container.textContent).not.toMatch(/complian/i);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("lets an org admin lock an area with a reason, then unlock it", async () => {
    const user = userEvent.setup();
    const { api: client, calls } = api();
    render(<PolicySettingsPage api={client} timeZone="Asia/Kolkata" />);
    await screen.findByRole("article", { name: "Attendance rules and shifts" });
    await user.click(within(card("Attendance rules and shifts")).getByRole("button", { name: "Lock" }));
    const dialog = await screen.findByRole("dialog", { name: "Lock attendance rules and shifts?" });
    await user.click(within(dialog).getByRole("button", { name: "Lock" }));
    expect(within(dialog).getByText("Give a reason, in 3 to 500 characters.")).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    await user.type(within(dialog).getByLabelText("Reason"), "Fixed for the audit");
    await user.click(within(dialog).getByRole("button", { name: "Lock" }));
    expect(await within(card("Attendance rules and shifts")).findByText("Locked by Pia Admin: Fixed for the audit")).toBeTruthy();
    expect(calls.find((c) => c.url === "/policy-settings/attendance/lock")?.body).toEqual({ reason: "Fixed for the audit" });
    await user.click(within(card("Attendance rules and shifts")).getByRole("button", { name: "Unlock" }));
    const un = await screen.findByRole("dialog", { name: "Unlock attendance rules and shifts?" });
    await user.type(within(un).getByLabelText("Reason"), "Audit finished");
    await user.click(within(un).getByRole("button", { name: "Unlock" }));
    expect(await within(card("Attendance rules and shifts")).findByText("Not locked")).toBeTruthy();
  });

  it("shows no Lock or Unlock to an owning role, and the lock as read-only", async () => {
    const { api: client } = api({ canLock: false, locked: true });
    render(<PolicySettingsPage api={client} timeZone="Asia/Kolkata" />);
    const a = await screen.findByRole("article", { name: "Attendance rules and shifts" });
    expect(within(a).getByText("Locked by Pia Admin: Fixed for the audit")).toBeTruthy();
    expect(within(a).getByText("Read-only until an org admin unlocks it")).toBeTruthy();
    expect(within(a).queryByRole("button", { name: /Lock|Unlock/ })).toBeNull();
  });

  it("says why a lock was refused", async () => {
    const user = userEvent.setup();
    const { api: client } = api({}, (c) => (c.url === "/policy-settings/attendance/lock" ? [409, { code: "already_locked" }] : undefined));
    render(<PolicySettingsPage api={client} timeZone="Asia/Kolkata" />);
    await screen.findByRole("article", { name: "Attendance rules and shifts" });
    await user.click(within(card("Attendance rules and shifts")).getByRole("button", { name: "Lock" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Reason"), "Fixed for the audit");
    await user.click(within(dialog).getByRole("button", { name: "Lock" }));
    expect(await within(dialog).findByText("Someone has locked it already. Close this and refresh.")).toBeTruthy();
  });

  it("opens the history with each version's values", async () => {
    const user = userEvent.setup();
    const { api: client } = api();
    render(<PolicySettingsPage api={client} timeZone="Asia/Kolkata" />);
    await screen.findByRole("article", { name: "Attendance rules and shifts" });
    await user.click(within(card("Attendance rules and shifts")).getByRole("button", { name: "History" }));
    const sheet = await screen.findByRole("dialog", { name: "Attendance rules and shifts: history" });
    const versions = await within(sheet).findAllByRole("listitem");
    expect(versions).toHaveLength(2);
    const [newest, first] = versions as [HTMLElement, HTMLElement];
    expect(within(newest).getByText("Version 2")).toBeTruthy();
    expect(within(newest).getByText("Grace minutes")).toBeTruthy();
    expect(within(newest).getByText("10")).toBeTruthy();
    expect(within(first).getByText("From the start")).toBeTruthy();
    expect(within(first).getByText("Source: Owner decision 2026-12-16 (items 2, 3); provisional default (BR-ATT-001)")).toBeTruthy();
  });

  it("shows the no-access state and a retry", async () => {
    const { api: forbidden } = api({}, (c) => (c.url === "/policy-settings" ? [403] : undefined));
    const { unmount } = render(<PolicySettingsPage api={forbidden} timeZone="Asia/Kolkata" />);
    expect(await screen.findByRole("heading", { name: "You don't have access to policy settings" })).toBeTruthy();
    unmount();
    const { api: failing } = api({}, (c) => (c.url === "/policy-settings" ? [500] : undefined));
    render(<PolicySettingsPage api={failing} timeZone="Asia/Kolkata" />);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
  });

  // Z-52a (KL-121): changes dated ahead, for the areas that take them.
  it("lists an area's changes dated ahead, and its owner cancels a pending one", async () => {
    const user = userEvent.setup();
    const { api: client, calls } = api();
    render(<PolicySettingsPage api={client} timeZone="Asia/Kolkata" />);
    await screen.findByRole("article", { name: "Attendance rules and shifts" });
    expect(within(card("Project dashboard and planner")).queryByRole("button", { name: "Dated ahead" })).toBeNull();
    await user.click(within(card("Attendance rules and shifts")).getByRole("button", { name: "Dated ahead" }));
    const dialog = await screen.findByRole("dialog", { name: "Attendance rules and shifts: dated ahead" });
    const items = await within(dialog).findAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]!.textContent).toContain("From 1 Jan 2027");
    expect(items[0]!.textContent).toContain("Pending");
    expect(items[0]!.textContent).toContain("Grace minutes");
    expect(items[0]!.textContent).toContain("20");
    expect(items[0]!.textContent).toContain("Scheduled by Sana Shifts");
    expect(items[1]!.textContent).toContain("Not applied");
    expect(items[1]!.textContent).toContain("The settings were locked on the day.");
    expect(within(items[1]!).queryByRole("button", { name: /Cancel/ })).toBeNull();
    await user.click(within(items[0]!).getByRole("button", { name: "Cancel change from 1 Jan 2027" }));
    expect(calls.some((c) => c.method === "DELETE" && c.url.endsWith("/scheduled-changes/0190a0a0-0000-7000-8000-000000002401"))).toBe(true);
    expect((await within(dialog).findAllByRole("listitem"))[0]!.textContent).toContain("Cancelled");
  });
});
