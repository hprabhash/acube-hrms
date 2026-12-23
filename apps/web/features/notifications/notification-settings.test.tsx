// Settings › Notifications (IMP-136 point 8; Settings.dc.html L2153-2157): the company's email
// switch per category, saved together, and "Outgoing email" as it really is: "Console (demo)"
// or "Not configured", never "Connected".
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { NotificationSettingsForm } from "./notification-settings";
import { settings } from "./test-fixtures";
import { LOCK_NOTE, lockedArea } from "@/features/policy-settings/lock-fixture";

function api(over: Record<string, unknown> = {}, put?: (c: Call) => [number, unknown?]) {
  return routedApi((c) => {
    if (c.url !== "/notification-settings") return [500];
    if (c.method === "PUT") return put ? put(c) : [200, settings({ ...over, categories: settings().categories.map((x) => ({ ...x, enabled: x.category === "payroll" ? false : x.enabled })) })];
    return [200, settings(over)];
  });
}

describe("NotificationSettingsForm", () => {
  it("shows each category's email switch and the outgoing email as the console sink", async () => {
    const { api: client } = api();
    const { container } = render(<NotificationSettingsForm api={client} />);
    const channels = await screen.findByRole("group", { name: /Email by category/ });
    expect(within(channels).getByRole("switch", { name: "Email for Approvals" }).getAttribute("aria-checked")).toBe("true");
    expect(within(channels).getByRole("switch", { name: "Email for Help desk" }).getAttribute("aria-checked")).toBe("false");
    const outgoing = screen.getByRole("group", { name: /Outgoing email/ });
    expect(outgoing.textContent).toContain("Console (demo)");
    expect(container.textContent).not.toContain("Connected");
    expect(screen.getByRole("link", { name: "Edit email templates" }).getAttribute("href")).toBe("/admin/integrations/email-templates");
    expect((screen.getByRole("button", { name: "Save changes" }) as HTMLButtonElement).disabled).toBe(true);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says Not configured when no email can be sent", async () => {
    const { api: client } = api({ outgoingEmail: { delivery: "none" } });
    render(<NotificationSettingsForm api={client} />);
    const outgoing = await screen.findByRole("group", { name: /Outgoing email/ });
    expect(outgoing.textContent).toContain("Not configured");
  });

  it("saves only the changed switches, and can discard", async () => {
    const { api: client, calls } = api();
    const user = userEvent.setup();
    render(<NotificationSettingsForm api={client} />);
    await user.click(await screen.findByRole("switch", { name: "Email for Payroll" }));
    await user.click(screen.getByRole("button", { name: "Discard" }));
    expect(screen.getByRole("switch", { name: "Email for Payroll" }).getAttribute("aria-checked")).toBe("true");
    await user.click(screen.getByRole("switch", { name: "Email for Payroll" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByRole("status", { name: "Notification settings saved" })).toBeTruthy();
    expect(calls.find((c) => c.method === "PUT")!.body).toEqual({ categories: [{ category: "payroll", enabled: false }] });
    expect(screen.getByRole("switch", { name: "Email for Payroll" }).getAttribute("aria-checked")).toBe("false");
  });

  it("says why a save or a read is refused", async () => {
    const { api: client } = api({}, () => [422, { errors: [{ pointer: "/categories/0/category", code: "enum" }] }]);
    const user = userEvent.setup();
    const { unmount } = render(<NotificationSettingsForm api={client} />);
    await user.click(await screen.findByRole("switch", { name: "Email for System" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect((await screen.findByRole("alert")).textContent).toContain("That category doesn't exist");
    unmount();
    render(<NotificationSettingsForm api={routedApi(() => [403, { code: "forbidden" }]).api} />);
    expect((await screen.findByRole("alert")).textContent).toContain("organisation settings permission for all branches");
  });
});

// Z-52e (KL-121): an org admin's lock shows before a save, and the switches are read-only.
describe("NotificationSettingsForm locked", () => {
  it("shows the lock and disables the switches and save", async () => {
    const { api: client } = routedApi((c) => (c.url === "/policy-settings" ? [200, lockedArea("notifications")] : [200, settings()]));
    render(<NotificationSettingsForm api={client} />);
    expect(await screen.findByText(LOCK_NOTE)).toBeTruthy();
    const switches = screen.getAllByRole("switch");
    expect(switches.length).toBeGreaterThan(0);
    for (const s of switches) expect(s).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "Save changes" })).toHaveProperty("disabled", true);
  });
});
