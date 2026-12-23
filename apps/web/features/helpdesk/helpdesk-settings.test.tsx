// Help desk settings (BR-HELP-001; IMP-117 settings, IMP-118): the SLA targets per priority, the
// reopen window and the due-soon threshold, with their source while they are the provisional
// defaults. Settings managers save them with If-Match; handlers read them. Against the fake API.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { LOCK_NOTE, lockedArea } from "@/features/policy-settings/lock-fixture";
import { axeViolations } from "@/test/axe";
import { HelpdeskSettingsView } from "./helpdesk-settings";

const SETTINGS = { targets: { urgent: 4, high: 8, normal: 24, low: 72 }, reopenDays: 7, dueSoonPercent: 85, isDefault: true, source: "Provisional default (BR-HELP-001, owner directive 2026-12-13)", version: '"0"' };

function fake(over: (c: Call) => Reply | undefined = () => undefined) {
  return routedApi((c) => over(c) ?? (c.url === "/helpdesk/settings" && c.method === "GET" ? [200, SETTINGS, { etag: '"0"' }] : [404, { status: 404 }]));
}

const field = (name: string) => screen.getByRole("spinbutton", { name }) as HTMLInputElement;

describe("HelpdeskSettingsView", () => {
  it("shows the provisional defaults with their source, and saves a change with If-Match", async () => {
    const { api, calls } = fake((c) =>
      c.method === "PUT" ? [200, { ...SETTINGS, targets: { ...SETTINGS.targets, urgent: 2 }, isDefault: false, source: "Company setting", version: '"1"' }, { etag: '"1"' }] : undefined,
    );
    const { container } = render(<HelpdeskSettingsView api={api} manages />);
    expect(screen.getByRole("heading", { level: 1, name: "Help desk settings" })).toBeTruthy();
    expect(await screen.findByText(/Provisional default \(BR-HELP-001, owner directive 2026-12-13\)/)).toBeTruthy();
    expect(field("Urgent").value).toBe("4");
    expect(field("High").value).toBe("8");
    expect(field("Normal").value).toBe("24");
    expect(field("Low").value).toBe("72");
    expect(field("Reopen window").value).toBe("7");
    expect(field("Due soon at").value).toBe("85");
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.clear(field("Urgent"));
    await userEvent.type(field("Urgent"), "2");
    await userEvent.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findByRole("status", { name: "Help desk settings saved" })).toBeTruthy();
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.headers.get("If-Match")).toBe('"0"');
    expect(put.body).toEqual({ targets: { urgent: 2, high: 8, normal: 24, low: 72 }, reopenDays: 7, dueSoonPercent: 85 });
    expect(screen.getByText("Company setting")).toBeTruthy();
  });

  it("checks the ranges the API allows and focuses the first field in error", async () => {
    const { api, calls } = fake();
    render(<HelpdeskSettingsView api={api} manages />);
    await screen.findByText(/Provisional default/);
    await userEvent.clear(field("High"));
    await userEvent.type(field("High"), "721");
    await userEvent.clear(field("Reopen window"));
    await userEvent.clear(field("Due soon at"));
    await userEvent.type(field("Due soon at"), "0");
    await userEvent.click(screen.getByRole("button", { name: "Save settings" }));
    expect(screen.getByText("Enter whole hours from 1 to 720.")).toBeTruthy();
    expect(screen.getByText("Enter whole days from 1 to 90.")).toBeTruthy();
    expect(screen.getByText("Enter a whole percentage from 1 to 100.")).toBeTruthy();
    expect(document.activeElement).toBe(field("High"));
    expect(calls.filter((c) => c.method === "PUT")).toEqual([]);
  });

  it("says when someone else saved first", async () => {
    const { api } = fake((c) => (c.method === "PUT" ? [412, { status: 412 }] : undefined));
    render(<HelpdeskSettingsView api={api} manages />);
    await screen.findByText(/Provisional default/);
    await userEvent.click(screen.getByRole("button", { name: "Save settings" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Someone else changed these settings. Refresh the page and try again.");
  });

  it("shows the settings read-only to a handler", async () => {
    render(<HelpdeskSettingsView api={fake().api} manages={false} />);
    const list = await screen.findByRole("region", { name: "SLA targets" });
    expect(within(list).getByText("Urgent")).toBeTruthy();
    expect(within(list).getByText("4 hours")).toBeTruthy();
    expect(within(list).getByText("3 days")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save settings" })).toBeNull();
    expect(screen.getByText("Only settings managers can change them.")).toBeTruthy();
  });

  it("loads and fails with a retry", async () => {
    let fail = true;
    const { api } = fake((c) => (fail && c.method === "GET" ? [500, { status: 500 }] : undefined));
    render(<HelpdeskSettingsView api={api} manages />);
    expect(screen.getByRole("status", { name: "Loading the settings" })).toBeTruthy();
    expect(await screen.findByText(/The settings could not be loaded/)).toBeTruthy();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/Provisional default/)).toBeTruthy();
  });
});

// Z-52e (KL-121): an org admin's lock shows before a save, and the settings are read-only.
describe("HelpdeskSettingsView locked", () => {
  it("shows the lock and no form", async () => {
    const { api } = fake((c) => (c.url === "/policy-settings" ? [200, lockedArea("helpdesk")] : undefined));
    render(<HelpdeskSettingsView api={api} manages />);
    expect(await screen.findByText(LOCK_NOTE)).toBeTruthy();
    expect(screen.getByText("Reopen window")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save settings" })).toBeNull();
    expect(screen.queryByText("Only settings managers can change them.")).toBeNull();
  });
});
