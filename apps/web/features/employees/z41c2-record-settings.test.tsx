// Z-41c2 (IMP-342; KL-117): the employee records settings' certification reminder days, 60 by
// default from the design, changed by HR for all branches and locked by an org admin; the skills
// panel names the company's days. Fictional data only.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { RecordSettingsForm } from "./record-settings";
import { SkillsPanel } from "./skills";

// Z-41d (IMP-343) adds the passport and visa reminder days to the same settings and save; D-80 (1)
// the items Profile strength counts (saved on their own, UX-B-019).
const settings = { certificationReminderDays: 60, travelReminderDays: 60, profileStrengthItems: ["personal_email", "mobile"], source: "Design 2026-12-12; provisional default (IMP-342)", effectiveFrom: null, version: '"1"' };
const lock = { lockedAt: "2026-12-22T10:00:00Z", lockedBy: "Ada Admin", reason: "Review" };

function settingsApi(over: (c: Call) => [number, unknown?] | undefined = () => undefined, locked = false) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.method === "GET" && c.url === "/employee-record-settings") return [200, settings];
    if (c.method === "GET" && c.url === "/policy-settings") return [200, { data: [{ area: "employee_records", lock: locked ? lock : null }] }];
    return [404];
  });
}

describe("Employee records settings (Z-41c2)", () => {
  it("shows the reminder days and saves a change", async () => {
    const { api, calls } = settingsApi((c) => (c.method === "PUT" ? [200, { ...settings, certificationReminderDays: 30, source: "Company setting", effectiveFrom: "2026-12-23" }] : undefined));
    const { container } = render(<RecordSettingsForm api={api} canManage />);
    const days = await screen.findByLabelText("Remind this many days before a certification expires");
    expect((days as HTMLInputElement).value).toBe("60");
    expect(screen.getByText(/Source: Provisional default/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.clear(days);
    await userEvent.type(days, "0");
    await userEvent.click(screen.getByRole("button", { name: "Save settings" }));
    expect(screen.getByText("Enter 1 to 365 days.")).toBeTruthy();
    await userEvent.clear(days);
    await userEvent.type(days, "30");
    await userEvent.click(screen.getByRole("button", { name: "Save settings" }));
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.body).toEqual({ certificationReminderDays: 30, travelReminderDays: 60 });
    expect(put?.headers.get("If-Match")).toBe('"1"');
    expect((await screen.findByRole("status", { name: "Reminders saved" })).textContent).toContain("Saved. Certifications are reminded 30 days before they expire, passports and visas 60 days before.");
  });

  it("is read-only for viewers and while locked", async () => {
    const { api } = settingsApi(undefined, true);
    render(<RecordSettingsForm api={api} canManage />);
    expect(await screen.findByText(/Locked by Ada Admin/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save settings" })).toBeNull();
    expect((screen.getByLabelText("Remind this many days before a certification expires") as HTMLInputElement).readOnly).toBe(true);
  });

  it("says when an org admin locked it meanwhile", async () => {
    const { api } = settingsApi((c) => (c.method === "PUT" ? [409, { code: "setting_locked" }] : undefined));
    render(<RecordSettingsForm api={api} canManage />);
    const days = await screen.findByLabelText("Remind this many days before a certification expires");
    await userEvent.clear(days);
    await userEvent.type(days, "45");
    await userEvent.click(screen.getByRole("button", { name: "Save settings" }));
    expect((await screen.findByRole("alert")).textContent).toBe("An org admin has locked these settings.");
  });

  it("the skills panel names the company's reminder days", async () => {
    const { api } = routedApi((c) =>
      c.url === "/me/skills" ? [200, { employeeId: "e1", skills: [], certifications: [], canEdit: true, canEndorse: false, canVerify: false, reminderDays: 30 }] : [200, { data: [] }],
    );
    render(<SkillsPanel api={api} scope={{ kind: "me" }} />);
    expect(await screen.findByText("Expiry reminders are sent 30 days ahead.")).toBeTruthy();
  });
});
