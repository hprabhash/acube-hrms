// My profile › Notifications (IMP-136 point 8; NOTIF-003): in-app is always on, email is chosen
// per category and saved at once, and the mandatory emails are shown locked.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { NotificationPreferences } from "./notification-preferences";

const CATS = ["approvals", "payroll", "system", "announcements", "helpdesk"];
const list = (off: string[] = []) => ({
  data: [{ notificationType: "leave.approved", channel: "in_app", enabled: true, mandatory: true }],
  email: CATS.map((category) => ({ category, enabled: !off.includes(category) })),
});

function api(put?: (c: Call) => [number, unknown?]) {
  let off: string[] = [];
  return routedApi((c) => {
    if (c.url !== "/me/notification-preferences") return [500];
    if (c.method === "PUT") {
      if (put) return put(c);
      const body = c.body as { email: { category: string; enabled: boolean }[] };
      for (const e of body.email) off = e.enabled ? off.filter((x) => x !== e.category) : [...off, e.category];
      return [200, list(off)];
    }
    return [200, list(off)];
  });
}

describe("NotificationPreferences", () => {
  it("shows in-app always on and email per category, with the mandatory emails locked", async () => {
    const { api: client } = api();
    const { container } = render(<NotificationPreferences api={client} />);
    const table = await screen.findByRole("table", { name: "Notification preferences" });
    const rows = within(table).getAllByRole("row");
    expect(rows.map((r) => r.querySelector("th")?.textContent)).toEqual(["Category", "Approvals", "Payroll", "System", "Announcements", "Help desk", "Security and sign-inRequiredSecurity alerts, invitations, password resets and exit decisions are always sent."]);
    const inApp = within(table).getByRole("switch", { name: "Payroll, in app" });
    expect(inApp.getAttribute("aria-checked")).toBe("true");
    expect((inApp as HTMLButtonElement).disabled).toBe(true);
    const email = within(table).getByRole("switch", { name: "Payroll, email" });
    expect(email.getAttribute("aria-checked")).toBe("true");
    expect((email as HTMLButtonElement).disabled).toBe(false);
    const locked = within(table).getByRole("switch", { name: "Security and sign-in, email" });
    expect((locked as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/In-app notifications are always on/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("saves an email choice at once and says so", async () => {
    const { api: client, calls } = api();
    const user = userEvent.setup();
    render(<NotificationPreferences api={client} />);
    await user.click(await screen.findByRole("switch", { name: "Payroll, email" }));
    expect(await screen.findByRole("status", { name: "Payroll emails turned off" })).toBeTruthy();
    expect(calls.find((c) => c.method === "PUT")!.body).toEqual({ email: [{ category: "payroll", enabled: false }] });
    expect(screen.getByRole("switch", { name: "Payroll, email" }).getAttribute("aria-checked")).toBe("false");
    await user.click(screen.getByRole("switch", { name: "Payroll, email" }));
    expect(await screen.findByRole("status", { name: "Payroll emails turned on" })).toBeTruthy();
  });

  it("undoes an email choice from its toast (D-68)", async () => {
    const { api: client, calls } = api();
    const user = userEvent.setup();
    render(<NotificationPreferences api={client} />);
    await user.click(await screen.findByRole("switch", { name: "Payroll, email" }));
    const toast = await screen.findByRole("status", { name: "Payroll emails turned off" });
    await user.click(within(toast).getByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("status", { name: "Payroll emails turned on" })).toBeTruthy();
    expect(calls.filter((c) => c.method === "PUT").at(-1)!.body).toEqual({ email: [{ category: "payroll", enabled: true }] });
    expect(screen.getByRole("switch", { name: "Payroll, email" }).getAttribute("aria-checked")).toBe("true");
  });

  it("puts the switch back and says why when the save is refused", async () => {
    const { api: client } = api(() => [422, { code: "validation_failed", errors: [{ pointer: "/email/0/category", code: "enum" }] }]);
    const user = userEvent.setup();
    render(<NotificationPreferences api={client} />);
    await user.click(await screen.findByRole("switch", { name: "System, email" }));
    expect((await screen.findByRole("alert")).textContent).toContain("That category doesn't exist");
    expect(screen.getByRole("switch", { name: "System, email" }).getAttribute("aria-checked")).toBe("true");
  });

  it("offers a retry when the preferences can't be read", async () => {
    const { api: client } = routedApi(() => [500]);
    render(<NotificationPreferences api={client} />);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
  });
});
